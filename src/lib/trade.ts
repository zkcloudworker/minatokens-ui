import "server-only";
import { Bids, Offers, Prisma, Chain } from "@prisma/client";
import { prisma } from "@/lib/db";
import type {
  TokenBidTransactionParams,
  TokenOfferTransactionParams,
  TokenTransaction,
  TokenTransactionType,
} from "@silvana-one/api";
import { getPrismaChainName } from "./chain";
import { isAddress } from "./validate";
import { log as logtail } from "@/lib/server-log";

const prismaChainName = getPrismaChainName();

const log = logtail.with({
  service: "trade",
});

export interface OfferInfo {
  tokenAddress: string;
  offerAddress: string;
  ownerAddress: string;
  amount: number;
  price: number;
}

export interface BidInfo {
  tokenAddress: string;
  bidAddress: string;
  ownerAddress: string;
  amount: number;
  price: number;
}

/** Saves the offer as it is on the blockchain. */
export async function writeOffer(params: OfferInfo) {
  const { offerAddress, tokenAddress, ownerAddress, amount, price } = params;
  return prisma.offers.upsert({
    where: {
      offerAddress_tokenAddress_chain: {
        offerAddress,
        tokenAddress,
        chain: prismaChainName,
      },
    },
    create: {
      offerAddress,
      tokenAddress,
      ownerAddress,
      chain: prismaChainName,
      amount,
      price,
    },
    update: {
      ownerAddress,
      amount,
      price,
    },
  });
}

export async function getOffers(params: {
  tokenAddress: string;
  ownerAddress?: string;
  maxItems?: number;
}) {
  const { tokenAddress, ownerAddress, maxItems = 5 } = params;
  const offers = await prisma.offers.findMany({
    where: {
      tokenAddress,
      chain: prismaChainName,
      amount: {
        gt: 0,
      },
      ...(ownerAddress !== undefined && { ownerAddress }),
    },
    orderBy: {
      price: "asc",
    },
    take: maxItems,
  });
  return offers;
}

export async function getOffer(params: {
  tokenAddress: string;
  offerAddress: string;
}) {
  const { tokenAddress, offerAddress } = params;
  const offer = await prisma.offers.findUnique({
    where: {
      offerAddress_tokenAddress_chain: {
        offerAddress,
        tokenAddress,
        chain: prismaChainName,
      },
    },
  });
  return offer;
}

/** Saves the bid as it is on the blockchain. */
export async function writeBid(params: BidInfo) {
  const { bidAddress, tokenAddress, ownerAddress, amount, price } = params;
  return prisma.bids.upsert({
    where: {
      bidAddress_tokenAddress_chain: {
        bidAddress,
        tokenAddress,
        chain: prismaChainName,
      },
    },
    create: {
      bidAddress,
      tokenAddress,
      ownerAddress,
      chain: prismaChainName,
      amount,
      price,
    },
    update: {
      ownerAddress,
      amount,
      price,
    },
  });
}

export async function getBids(params: {
  tokenAddress: string;
  ownerAddress?: string;
  maxItems?: number;
}) {
  const { tokenAddress, ownerAddress, maxItems = 5 } = params;
  const bids = await prisma.bids.findMany({
    where: {
      tokenAddress,
      chain: prismaChainName,
      amount: {
        gt: 0,
      },
      ...(ownerAddress !== undefined && { ownerAddress }),
    },
    orderBy: {
      price: "desc",
    },
    take: maxItems,
  });
  return bids;
}

export async function getBid(params: {
  tokenAddress: string;
  bidAddress: string;
}) {
  const { tokenAddress, bidAddress } = params;
  const bid = await prisma.bids.findUnique({
    where: {
      bidAddress_tokenAddress_chain: {
        bidAddress,
        tokenAddress,
        chain: prismaChainName,
      },
    },
  });
  return bid;
}

export async function getOrderbook(params: {
  tokenAddress: string;
  ownerAddress?: string;
  maxItems?: number;
}) {
  const { tokenAddress, ownerAddress, maxItems = 5 } = params;
  const offers = getOffers({ tokenAddress, ownerAddress, maxItems });
  const bids = getBids({ tokenAddress, ownerAddress, maxItems });
  return { offers: await offers, bids: await bids };
}

export async function getTokenBids(
  tokenAddresses: string[]
): Promise<Record<string, Bids | null>> {
  if (tokenAddresses.length === 0) return {};
  const bids = await prisma.$queryRaw<Bids[]>(Prisma.sql`
    SELECT DISTINCT ON ("tokenAddress")
      *
    FROM "Bids"
    WHERE "tokenAddress" IN (${Prisma.join(tokenAddresses)})
      AND "chain"::text = ${prismaChainName}
      AND "amount" > 0
    ORDER BY "tokenAddress", "price" DESC
  `);

  const result: Record<string, Bids | null> = {};
  tokenAddresses.forEach((tokenAddress) => {
    result[tokenAddress] =
      bids.find((b) => b.tokenAddress === tokenAddress) || null;
  });

  return result;
}

export async function getTokenOffers(
  tokenAddresses: string[]
): Promise<Record<string, Offers | null>> {
  if (tokenAddresses.length === 0) return {};
  const offers = await prisma.$queryRaw<Offers[]>(Prisma.sql`
    SELECT DISTINCT ON ("tokenAddress")
      *
    FROM "Offers"
    WHERE "tokenAddress" IN (${Prisma.join(tokenAddresses)})
      AND "chain"::text = ${prismaChainName}
      AND "amount" > 0
    ORDER BY "tokenAddress", "price" ASC
  `);

  const result: Record<string, Offers | null> = {};
  tokenAddresses.forEach((tokenAddress) => {
    result[tokenAddress] =
      offers.find((o) => o.tokenAddress === tokenAddress) || null;
  });

  return result;
}

/**
 * Saves the addresses of the offers and bids that the transactions create,
 * with zero amount and price. `refreshNewOrders` in token-info.ts replaces the
 * zeros with the values from the blockchain, until then they are not shown.
 */
export async function registerNewOrders(
  txs: TokenTransaction[]
): Promise<void> {
  const chain = prismaChainName;
  const amount = 0;
  const price = 0;
  for (const { request, sender: ownerAddress } of txs) {
    const { txType, tokenAddress, offerAddress, bidAddress } =
      request as Partial<TokenOfferTransactionParams> &
        Partial<TokenBidTransactionParams> & { txType: TokenTransactionType };
    if (!isAddress(tokenAddress)) continue;
    const common = { tokenAddress, ownerAddress, chain, amount, price };
    try {
      if (txType === "token:offer:create" && isAddress(offerAddress))
        await prisma.offers.createMany({
          data: [{ offerAddress, ...common }],
          skipDuplicates: true,
        });
      if (txType === "token:bid:create" && isAddress(bidAddress))
        await prisma.bids.createMany({
          data: [{ bidAddress, ...common }],
          skipDuplicates: true,
        });
    } catch (error) {
      log.error("Cannot register a new order", { error, txType, tokenAddress });
    }
  }
}

/** The new orders that are not read from the blockchain yet, see `registerNewOrders`. */
export async function getNewOrders(tokenAddress: string) {
  const query = {
    where: {
      tokenAddress,
      chain: prismaChainName,
      amount: 0,
      price: 0,
      createdAt: { gte: new Date(Date.now() - 3 * 60 * 60 * 1000) },
    },
    orderBy: { createdAt: "desc" as const },
    take: 5,
  };
  const [offers, bids] = await Promise.all([
    prisma.offers.findMany(query),
    prisma.bids.findMany(query),
  ]);
  return { offers, bids };
}
