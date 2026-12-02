import type { ArgsDef } from "citty";

/**
 * `--local` runs a command in local mode: no Taskless API call, no auth
 * lookup, and only what can run on this machine without the service.
 * `--anonymous` is the flag's original name, kept as an alias so existing
 * scripts, CI configs and installed recipes keep working (taskless/cli#732).
 *
 * The alias is declared as its own argument rather than through citty's
 * `alias`, because citty renders every alias in usage with a single dash, so
 * `--help` would advertise `-anonymous`, which parses as `-a -n -o …`.
 */
export function localModeFlags(description: string) {
  return {
    local: { type: "boolean", description, default: false },
    anonymous: {
      type: "boolean",
      description: "Alias of --local, its original name",
      default: false,
    },
  } as const satisfies ArgsDef;
}

/** Whether a command was asked to run in local mode, by either spelling. */
export function isLocalMode(args: {
  local?: boolean;
  anonymous?: boolean;
}): boolean {
  return args.local === true || args.anonymous === true;
}
