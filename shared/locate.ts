import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

// Nel browser il percorso di un file trascinato non è leggibile: il client manda al daemon
// ciò che il browser espone (nome, peso, data di modifica) e il daemon ritrova il file.
export const locateDroppedRpc = defineRpc({
  name: "locate-dropped",
  input: z.object({
    files: z.array(
      z.object({
        name: z.string().min(1),
        size: z.number(),
        lastModified: z.number(),
        directory: z.boolean(),
      }),
    ),
  }),
  output: z.object({
    // null se anche uno solo dei file non è stato trovato.
    paths: z.array(z.string()).nullable(),
  }),
});
