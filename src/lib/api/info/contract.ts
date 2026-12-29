import "server-only";
import { initBlockchain } from "@silvana-one/mina-utils";
import { ContractInfoRequest, ContractInfo } from "@silvana-one/api";
import { getContractInfo } from "@silvana-one/abi";
import { ApiName, ApiResponse } from "../api-types";
import { checkAddress } from "../utils/address";
import { getChain } from "@/lib/chain";
import { log as logtail } from "@/lib/server-log";
import { buildInTurn } from "@/lib/transaction-lock";
const log = logtail.with({
  service: "contract",
  chain: getChain(),
});
const chain = getChain();

export async function contract(props: {
  params: ContractInfoRequest;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<ContractInfo[]>> {
  const { params, name, apiKeyAddress } = props;
  const { address, tokenId } = params;

  try {
    await initBlockchain({ chain });

    if (!address || !checkAddress(address)) {
      return {
        status: 400,
        json: { error: "Invalid address" },
      };
    }

    // The library reads the state of the contract, so no build may run meanwhile
    const contractInfo = await buildInTurn(() =>
      getContractInfo({ address, tokenId, chain })
    );
    return {
      status: 200,
      json: contractInfo,
    };
  } catch (error) {
    log.error("contract catch", { params, error });
    return {
      status: 500,
      json: { error: "Failed to get contract info" },
    };
  }
}
