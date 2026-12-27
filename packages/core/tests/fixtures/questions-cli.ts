import { args, confirm, createCommandFactory, defineCli, multiselect, select, text } from "../../index";

const EMPTY = "Type at least one character, or press Esc to leave the form";
const CHOICES = [
  { hint: "the whole report, with every source that it was made from", label: "Everything", value: "all" },
  { label: "Nothing", value: "none" },
];

const questions: Record<string, () => Promise<unknown>> = {
  confirm: () => confirm({ message: "Send the report to everybody who asked for it?" }),
  multiselect: () => multiselect({ message: "Which parts of the report do you want?", options: CHOICES }),
  select: () => select({ message: "Which part of the report comes first?", options: CHOICES }),
  text: () =>
    text({
      message: "Your answer to write-the-report\nquestion: Which format does the report have, and who reads it?",
      validate: (value) => (value ? undefined : EMPTY),
    }),
};

const defineCommand = createCommandFactory<object>();

const form = defineCommand({
  args: args({
    kinds: { default: "text,multiselect,select,confirm", description: "Questions to ask, in order", type: "string" },
  }),
  description: "Ask several questions",
  name: "form",
  run: async (ctx) => {
    const answers: unknown[] = [];
    for (const kind of ctx.args.kinds.split(",")) answers.push(await questions[kind]?.());
    ctx.output.result(answers, (data) => `answers=${JSON.stringify(data)}`);
  },
});

void defineCli({ bin: "questions", commands: [form], name: "Questions", version: "1.0.0" }).main();
