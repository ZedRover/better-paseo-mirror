const valueOptions = new Set(["access", "otp", "tag", "registry", "provenance-file"]);
const booleanOptions = new Set(["dry-run", "provenance", "ignore-scripts", "json"]);
const publishOnly = new Set(["access", "otp", "tag", "dry-run", "provenance", "provenance-file"]);

export function parseReleaseArgs(args) {
  const options = { npmArgs: [], registryArgs: [] };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!/^--[^=]+(?:=.*)?$/.test(argument)) {
      throw new Error("Use named options only; a release cannot accept an npm publish target");
    }
    const separator = argument.indexOf("=");
    const key = argument.slice(2, separator < 0 ? undefined : separator);
    let value = separator < 0 ? undefined : argument.slice(separator + 1);
    const takeValue = () => {
      if (value === undefined) value = args[index += 1];
      if (!value || value.startsWith("-") || /[\0\r\n]/.test(value)) {
        throw new Error(`--${key} requires a nonempty value that does not begin with '-'`);
      }
      return value;
    };
    if (key === "ref") {
      options.ref = takeValue();
      continue;
    }
    if (key === "revision") {
      options.revision = takeValue();
      if (!/^[1-9][0-9]*$/.test(options.revision)) throw new Error("--revision must be a positive integer");
      continue;
    }
    if (key === "tag" || key === "access") {
      throw new Error("The publisher chooses the dist-tag and access itself");
    }
    const positiveKey = key.replace(/^no-/, "");
    if (["workspace", "workspaces", "include-workspace-root", "prefix", "global"].some((blocked) => blocked.startsWith(positiveKey))) {
      throw new Error("Options that redirect npm to another project or command are not supported");
    }
    if (valueOptions.has(key)) takeValue();
    else if (booleanOptions.has(positiveKey)) {
      if (value === undefined && /^(true|false)$/.test(args[index + 1] || "")) value = args[index += 1];
      if (value !== undefined && value !== "true" && value !== "false") throw new Error(`--${key} requires true or false`);
    } else if (value === undefined && args[index + 1] && !args[index + 1].startsWith("-")) {
      throw new Error("Use --option=value for additional npm configuration options");
    }
    const option = value === undefined ? `--${key}` : `--${key}=${value}`;
    options.npmArgs.push(option);
    if (!publishOnly.has(positiveKey)) options.registryArgs.push(option);
  }
  return options;
}
