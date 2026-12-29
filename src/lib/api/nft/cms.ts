import "server-only";
import assert from "assert";
import { Chain as PrismaChain } from "@prisma/client";
import { prisma } from "@/lib/db";
import { CmsnftData } from "@silvana-one/api";
import { ApiName, ApiResponse } from "../api-types";
import { getChain, getPrismaChainName } from "@/lib/chain";
import { log as logtail } from "@/lib/server-log";
import { getNftInfo } from "../info/nft-info";
import { initBlockchain, fetchMinaAccount } from "@silvana-one/mina-utils";
import { checkAddress } from "@/lib/address";
import { CMS_DELETE_ACTION, checkCmsSignature } from "@/lib/cms-signature";

const chain = getChain();
const prismaChain = getPrismaChainName();
const log = logtail.with({
  service: "api",
  function: "cms",
  chain,
});

export interface CmsStoreNFTParams {
  signature: string;
  nft: CmsnftData;
}

export interface CmsStoreNFTResponse {
  success: boolean;
  /** identifies the saved NFT, for example to delete it */
  id: number;
}

export interface CmsReadNFTParams {
  collectionAddress: string;
  nftName?: string;
  /** made by the user who saved the NFTs, the answer has only the NFTs of this user */
  signature: string;
}

export interface CmsReadNFTResponse {
  nfts: CmsnftData[];
}

export interface CmsDeleteNFTParams {
  collectionAddress: string;
  /** from the answer of cms/store or cms/read. Several saved NFTs can have the same name. */
  id: number;
  /** made by the user who saved the NFT */
  signature: string;
}

export interface CmsDeleteNFTResponse {
  success: boolean;
  /** 0 if this user has no such saved NFT, for example because it is already deleted */
  deleted: number;
}

export interface CmsReserveNFTParams {
  collectionAddress: string;
  nftName: string;
  reserve: boolean;
  signature?: string;
}

export interface CmsReserveNFTResponse {
  reserved: boolean;
  nft: CmsnftData;
}

export interface CmsStoreSignatureData {
  nft: CmsnftData;
  expiry: number;
}

export interface CmsReadSignatureData {
  collectionAddress: string;
  nftName?: string;
  expiry: number;
}

export interface CmsDeleteSignatureData {
  action: typeof CMS_DELETE_ACTION;
  collectionAddress: string;
  id: number;
  /** only for the user, who sees it in the wallet */
  nftName?: string;
  expiry: number;
}

export interface CmsReserveSignatureData {
  collectionAddress: string;
  nftName: string;
  reserve?: boolean;
  expiry: number;
}

export async function cmsStoreNFT(props: {
  params: CmsStoreNFTParams;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<CmsStoreNFTResponse>> {
  try {
    const { params, name, apiKeyAddress } = props;
    const { signature, nft } = params;
    const signed = checkCmsSignature({ signature, chain });
    if (!signed.ok) return { status: 400, json: { error: signed.error } };
    if (!nft || typeof nft !== "object") {
      return {
        status: 400,
        json: { error: "Invalid NFT data" },
      };
    }

    // Compare the signed NFT and nft using deep equality check that ignores property order

    try {
      assert.deepStrictEqual(signed.data.nft, nft);
    } catch (error) {
      return {
        status: 400,
        json: {
          error: "NFT data in signature does not match provided NFT data",
        },
      };
    }

    await initBlockchain({ chain });
    if (!checkAddress(nft.collectionAddress)) {
      return {
        status: 400,
        json: { error: "Invalid collection address" },
      };
    }

    const collectionInfo = await getNftInfo({
      collectionAddress: nft.collectionAddress,
    });
    if (!collectionInfo) {
      return {
        status: 400,
        json: { error: "Collection not found" },
      };
    }
    if (collectionInfo?.collection?.creator !== signed.publicKey) {
      return {
        status: 400,
        json: {
          error:
            "The creator of the collection is not the same as the person who signed the message",
        },
      };
    }

    const savedNft = await prisma.nFTCMS.create({
      // field by field, because the caller must not choose the id or the dates
      data: {
        collectionAddress: nft.collectionAddress,
        name: nft.name,
        symbol: nft.symbol,
        description: nft.description,
        imageURL: nft.imageURL,
        metadataVerificationKeyHash: nft.metadataVerificationKeyHash,
        price: nft.price,
        chain: prismaChain as PrismaChain,
        createdBy: signed.publicKey,
        traits: nft.traits ? JSON.stringify({ traits: nft.traits }) : undefined,
        mintStart: nft.mintStart ? new Date(nft.mintStart) : undefined,
        mintEnd: nft.mintEnd ? new Date(nft.mintEnd) : undefined,
        nftData: nft.nftData ? JSON.stringify(nft.nftData) : undefined,
      },
    });

    console.log("saved NFT to CMS with id", savedNft.id);

    return {
      status: 200,
      json: { success: true, id: savedNft.id },
    };
  } catch (error: any) {
    log.error("Error verifying signature", { error });
    return {
      status: 400,
      json: { error: error?.message },
    };
  }
}

export async function cmsReadNFT(props: {
  params: CmsReadNFTParams;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<CmsReadNFTResponse>> {
  try {
    const { params, name, apiKeyAddress } = props;
    const { collectionAddress, nftName, signature } = params;
    if (!signature) {
      return {
        status: 401,
        json: {
          error: "The signature of the user who saved the NFTs is required",
        },
      };
    }
    const signed = checkCmsSignature({ signature, chain });
    if (!signed.ok) return { status: 401, json: { error: signed.error } };
    if (signed.data.collectionAddress !== collectionAddress) {
      return {
        status: 400,
        json: { error: "Invalid collection address" },
      };
    }
    if (signed.data.nftName && signed.data.nftName !== nftName) {
      return {
        status: 400,
        json: { error: "Invalid NFT name" },
      };
    }

    const savedNfts = await prisma.nFTCMS.findMany({
      where: {
        collectionAddress,
        chain: prismaChain as PrismaChain,
        // only the user who saved an NFT can read it
        createdBy: signed.publicKey,
        ...(nftName ? { name: nftName } : {}),
      },
    });

    const nfts: CmsnftData[] = savedNfts.map((nft) => {
      return {
        ...nft,
        // stored as { traits: [...] }, the API returns the list itself
        traits: nft.traits
          ? JSON.parse(nft.traits as string).traits
          : undefined,
        symbol: nft.symbol || undefined,
        nftData: nft.nftData ? JSON.parse(nft.nftData as string) : undefined,
        description: nft.description || undefined,
        metadataVerificationKeyHash:
          nft.metadataVerificationKeyHash || undefined,
        mintStart: nft.mintStart ? nft.mintStart.valueOf() : undefined,
        mintEnd: nft.mintEnd ? nft.mintEnd.valueOf() : undefined,
        price: nft.price || undefined,
      };
    });

    return {
      status: 200,
      json: { nfts },
    };
  } catch (error: any) {
    log.error("Error verifying signature", { error });
    return {
      status: 400,
      json: { error: error?.message },
    };
  }
}

/** the largest id that the database can hold */
const MAX_ID = 2 ** 31 - 1;

export async function cmsDeleteNFT(props: {
  params: CmsDeleteNFTParams;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<CmsDeleteNFTResponse>> {
  const { collectionAddress, id, signature } = props.params;
  if (!Number.isInteger(id) || id <= 0 || id > MAX_ID)
    return {
      status: 400,
      json: { error: "The id of the saved NFT is required" },
    };
  const signed = checkCmsSignature({
    signature,
    chain,
    action: CMS_DELETE_ACTION,
  });
  if (!signed.ok) return { status: 401, json: { error: signed.error } };
  if (
    typeof collectionAddress !== "string" ||
    signed.data.collectionAddress !== collectionAddress ||
    signed.data.id !== id
  )
    return {
      status: 400,
      json: { error: "The signature was made for another saved NFT" },
    };

  try {
    const { count } = await prisma.nFTCMS.deleteMany({
      where: {
        id,
        collectionAddress,
        chain: prismaChain as PrismaChain,
        // only the user who saved an NFT can delete it
        createdBy: signed.publicKey,
      },
    });
    return { status: 200, json: { success: true, deleted: count } };
  } catch (error: any) {
    log.error("Cannot delete the saved NFT", { error });
    return { status: 500, json: { error: "Cannot delete the saved NFT" } };
  }
}

const reserveQuestionary = `
  Questionary for Collection Creator for implementing reserve feature for collection:

  - Mint start date and time
  - Mint end date and time
  - What address should receive mint fees. Can it be the creator address or NFTadmin admin address?
  - Max number of NFTs per address (public key B62...)
  - Max number of NFTs per ip address
  - Max mint rate per minute and per hour
  - Whitelist of addresses that are allowed to mint
  - Blacklist of addresses that are not allowed to mint
  - Blacklist of ip addresses that are not allowed to mint
  - List of allowed countries (by country code)
  - List of not allowed countries (by country code)
  - Should be fully decentralized mint using token accounts of admin contract? (will cost 1.2 MINA per NFT in advance for network fees for creation of token accounts in advance, or pre-generated private keys for all NFTs can be used) or should use centralized sequencer with rate limits (no upfront cost)
  - Should be minted NFTs shown to user after mint request or after the inclusion in the block (can take few hours in case of airdrop)
  - What methods should be used for nonce management: graphql, blockberry, redis, increment with timeouts (affect fail rate of mint)
  - Will the mint be sent by the one address in case of airdrop of should txs be signed by users
  - Who is paying network fees
  - Should the address and the private key be generated on saving the NFT to the CMS. Where NFT private key should be stored
  - What progress info should see the user after mint request. Should it be cached in case of mint taking several hours?

  Please answer the questions above and send to support@minanft.io. 
  If you have any questions, need help or would like to discuss the implementation details, please contact us.
`;

export async function cmsReserveNFT(props: {
  params: CmsReserveNFTParams;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<CmsReserveNFTResponse>> {
  return {
    status: 400,
    json: {
      error:
        "Contact support@minanft.io to enable reserve feature for your collection, answering the questions:" +
        reserveQuestionary,
    },
  };
}
