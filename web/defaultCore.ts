/** The engine a build plays on when `LOS_CORE` names none. The other one is `core=` away in the address. */
export const DEFAULT_CORE: "python" | "ts" = "python";

/** `LOS_CORE=ts` or `LOS_CORE=python`, read where a build is made and where it is tested. */
export const chosenCore = (named: string | undefined): "python" | "ts" => (named === "ts" || named === "python" ? named : DEFAULT_CORE);
