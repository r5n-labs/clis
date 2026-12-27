import { inputLines, loadSource, outcome, type Query } from "./reference-kit";

type Env = Record<string, string | undefined>;

const service = (name: string) => loadSource(`services/update/${name}.ts`);

const values = ([registry, npm]: (string | null)[]): Env => ({
  ARI_UPDATE_REGISTRY: registry ?? undefined,
  npm_config_registry: npm ?? undefined,
});

export const updateQueries: Record<string, Query> = {
  "update-registries": async () => {
    const { registryLocation } = await service("location");
    return inputLines((given: (string | null)[]) => {
      const location = registryLocation(values(given));
      return JSON.stringify(location.kind === "ok" ? location.url : [location.reason]);
    });
  },
  "update-versions": async () => {
    const { isNewer, isPrerelease, isSemver, newestRelease } = await service("version");
    return inputLines(([current, latest, next]: [string, string | null, string | null]) => {
      const offered = outcome(() => newestRelease(current, { latest, next }));
      const newer = [latest, next].map((one) =>
        one === null || isSemver(one) ? outcome(() => isNewer(one, current)) : "none",
      );
      return [isSemver(current), isPrerelease(current), offered, ...newer].join(" ");
    });
  },
};
