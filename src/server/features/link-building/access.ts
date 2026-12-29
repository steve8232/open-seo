import { AppError } from "@/server/lib/errors";
import {
  isEveryAppServerAuthMode,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";

/** Link building exists only on a self-hosted install. */
export async function linkBuildingAvailable(): Promise<boolean> {
  if (await isHostedServerAuthMode()) return false;
  return !(await isEveryAppServerAuthMode());
}

export async function requireLinkBuilding(): Promise<void> {
  if (!(await linkBuildingAvailable())) {
    throw new AppError(
      "NOT_FOUND",
      "Link building is not available on this install.",
    );
  }
}
