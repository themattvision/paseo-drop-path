import type { PluginClientContext } from "@getpaseo/plugin/client";
import { installDropPath } from "./client/web";

export default function contribute(client: PluginClientContext) {
  return installDropPath(client);
}
