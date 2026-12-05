import * as z from "zod/mini";

export const followUpDays = z.literal([0, 1, 3, 7]);
