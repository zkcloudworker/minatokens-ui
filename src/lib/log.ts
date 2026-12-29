"use client";
import { log as logtail } from "@logtail/next";
import { nanoid } from "nanoid";
import { getChain } from "./chain";

export const log = logtail.with({
  id: nanoid(),
  chainId: getChain(),
  service: "web",
});
