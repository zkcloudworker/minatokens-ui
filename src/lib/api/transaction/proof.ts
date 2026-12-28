import "server-only";
import { JobId, JobResult } from "@silvana-one/api";
import { ApiName, ApiResponse } from "../api-types";
import { TokenAPI } from "@silvana-one/mina-prover";
import { updateActivityTxHash } from "@/lib/activity";
import { getChain } from "@/lib/chain";
import { pendingHashes } from "@/lib/token-activity";
import { isJobId } from "@/lib/validate";

const ZKCW_JWT = process.env.ZKCW_JWT;
const chain = getChain();

export async function proof(props: {
  params: JobId;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<JobResult>> {
  const { params, name, apiKeyAddress } = props;
  const { jobId } = params;

  if (!isJobId(jobId)) {
    return {
      status: 400,
      json: { error: "Invalid jobId" },
    };
  }

  if (ZKCW_JWT === undefined) throw new Error("ZKCW_JWT is undefined");
  const api = new TokenAPI({
    jwt: ZKCW_JWT,
    chain,
    repo: process.env.ZKCW_TOKEN_REPO,
  });

  const result = await api.getResults(jobId);
  if (!result) {
    return {
      status: 500,
      json: { error: "Failed to get job result" },
    };
  }

  // the prover has sent the transactions, now the hash of the activities is known
  if (result.success)
    for (const [index, { hash }] of (result.results ?? []).entries())
      if (hash)
        await updateActivityTxHash({
          jobId,
          pendingHashes: pendingHashes(jobId, index),
          txHash: hash,
        });

  return {
    status: 200,
    json: result,
  };
}
