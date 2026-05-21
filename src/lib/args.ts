export const getArgValue = (args: string[], flag: string): string | undefined => {
  const index = args.findIndex((arg) => arg === flag);
  return index >= 0 ? args[index + 1] : undefined;
};

export const getPlainTextArg = (args: string[], excludedFlags: string[]): string => {
  return args
    .filter((arg, index) => {
      const previous = args[index - 1];
      return !arg.startsWith("--") && !excludedFlags.includes(previous ?? "");
    })
    .join(" ")
    .trim();
};
