import type { NextApiRequest, NextApiResponse } from "next";

export default function handler(
  _req: NextApiRequest,
  res: NextApiResponse<{ error: string }>
) {
  res.status(410).json({
    error:
      "This endpoint was removed. Get devnet MINA at https://faucet.minaprotocol.com",
  });
}
