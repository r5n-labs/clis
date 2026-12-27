import { inputFile, loadSource, type Query } from "./reference-kit";
import { answered } from "./reference-store";

type Step = [name: string, ...args: never[]];
type Act = (...args: never[]) => unknown;

async function acts(): Promise<Record<string, Act>> {
  const shared = await loadSource("commands/shared.ts");
  const doctor = await loadSource("services/doctor/result.ts");
  const checks = (statuses: string[]) => statuses.map((status) => ({ detail: "", hint: null, name: "", status }));
  const inRun = (marker: string | null, run: () => unknown): unknown => {
    if (marker === null) delete process.env.ARI_RUN;
    else process.env.ARI_RUN = marker;
    return run();
  };
  return {
    commaList: (value: string | null) => shared.commaList(value ?? undefined),
    countChecks: (statuses: string[]) => doctor.countChecks(checks(statuses)),
    doctorFail: doctor.fail,
    doctorPass: doctor.pass,
    doctorWarn: doctor.warn,
    fromInstallCheck: doctor.fromInstallCheck,
    modelOption: (value: string | null, flag: string) => shared.modelOption(value ?? undefined, flag) ?? null,
    optionalText: (value: string | null, flag: string) => shared.optionalText(value ?? undefined, flag) ?? null,
    quote: doctor.quote,
    renderGates: shared.renderGates,
    requireOutsideRun: (marker: string | null, action: string, hint: string | null) =>
      inRun(marker, () => shared.requireOutsideRun(action, hint ?? undefined)),
    requireTerminal: shared.requireTerminal,
    supersedeHint: () => shared.SUPERSEDE_IN_RUN_HINT,
    visibleLine: doctor.visibleLine,
  };
}

export const commandQueries: Record<string, Query> = {
  "shared-texts": async () => {
    const known = await acts();
    const lines: string[] = [];
    for (const [name, ...args] of JSON.parse(inputFile(0)) as Step[]) {
      const act = known[name];
      if (!act) throw new Error(`No step ${name}`);
      lines.push(await answered(() => act(...args)));
    }
    return lines.join("\n");
  },
};
