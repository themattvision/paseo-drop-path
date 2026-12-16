import type { PluginServerContext } from "@getpaseo/plugin/server";
import { locateDropped } from "./server/locate";
import { locateDroppedRpc } from "./shared/locate";

export default function contribute(server: PluginServerContext) {
  server.handle(locateDroppedRpc, (input) => locateDropped(input));
  return () => {};
}
