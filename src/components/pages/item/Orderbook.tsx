import { Orderbook, Order } from "@/components/orderbook/OrderBook";
import {
  MintAddress,
  TokenAction,
  TokenState,
  TokenActionData,
  TokenActionTransactionParams,
} from "@/tokens/lib/token";
import { useState, useEffect } from "react";
import { bidInfo, getOrderbook, offerInfo } from "@/actions/info";
import {
  TokenBuyTransactionParams,
  TokenSellTransactionParams,
} from "@silvana-one/api";
import { useContext } from "react";
import { AddressContext } from "@/context/address";
import {
  fromChainPrice,
  fromUnits,
  MINA_DECIMALS,
  toUnits,
} from "@/lib/units";

export function OrderbookTab({
  tokenAddress,
  tokenState,
  symbol,
  decimals,
  onSubmit,
  tab,
}: {
  tokenAddress: string;
  tokenState: TokenState | undefined;
  symbol: string;
  decimals: number;
  onSubmit: (data: TokenActionData) => void;
  tab: TokenAction;
}) {
  const [bids, setBids] = useState<Order[]>([]);
  const [offers, setOffers] = useState<Order[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const { address } = useContext(AddressContext);

  useEffect(() => {
    let isActual = true;
    const fetchOrderbook = async () => {
      if (!address && tab === "withdraw") {
        setBids([]);
        setOffers([]);
        setIsLoaded(true);
        return;
      }
      const orderbook = await getOrderbook({
        tokenAddress,
        ownerAddress: tab === "withdraw" ? address : undefined,
        maxItems: tab === "withdraw" ? 100 : 20,
      });
      if (!isActual) return;
      //setBids(orderbook.bids);

      const offers: Order[] = orderbook.offers
        .map(
          (offer) =>
            ({
              amount: fromUnits(offer.amount, decimals),
              price: fromChainPrice(offer.price, decimals),
              chainPrice: Number(offer.price),
              address: offer.offerAddress,
              type: "offer",
            } satisfies Order)
        )
        .sort((a, b) => a.price - b.price);
      setOffers(offers.filter((offer) => offer.amount > 0 && offer.price > 0));
      const bids: Order[] = orderbook.bids
        .map(
          (bid) =>
            ({
              // a bid holds MINA, the amount of tokens depends on the price
              amount:
                fromUnits(bid.amount, MINA_DECIMALS) /
                (tab === "orderbook"
                  ? fromChainPrice(bid.price, decimals)
                  : 1),
              price: fromChainPrice(bid.price, decimals),
              chainPrice: Number(bid.price),
              address: bid.bidAddress,
              type: "bid",
            } satisfies Order)
        )
        .sort((a, b) => b.price - a.price);
      setBids(bids.filter((bid) => bid.amount > 0 && bid.price > 0));
      setIsLoaded(true);
      const length = Math.max(offers.length, bids.length);
      for (let i = 0; i < length; i++) {
        if (i < offers.length) {
          const info = await offerInfo({
            tokenAddress,
            offerAddress: offers[i].address,
          });
          if (
            info.status === 200 &&
            (info.json.price !== offers[i].chainPrice ||
              fromUnits(info.json.amount, decimals) !== offers[i].amount)
          ) {
            if (info.json.amount !== 0) {
              offers[i].price = fromChainPrice(info.json.price, decimals);
              offers[i].chainPrice = info.json.price;
              offers[i].amount = fromUnits(info.json.amount, decimals);
            } else {
              offers.splice(i, 1);
            }
            setOffers(
              offers.filter((offer) => offer.amount > 0 && offer.price > 0)
            );
          }
        }
        if (i < bids.length) {
          const info = await bidInfo({
            tokenAddress,
            bidAddress: bids[i].address,
          });
          if (
            info.status === 200 &&
            (info.json.price !== bids[i].chainPrice ||
              fromUnits(info.json.amount, MINA_DECIMALS) !==
                bids[i].amount * (tab === "orderbook" ? bids[i].price : 1))
          ) {
            if (info.json.amount !== 0) {
              bids[i].price = fromChainPrice(info.json.price, decimals);
              bids[i].chainPrice = info.json.price;
              bids[i].amount =
                fromUnits(info.json.amount, MINA_DECIMALS) /
                (tab === "orderbook" ? bids[i].price : 1);
            } else {
              bids.splice(i, 1);
            }
            setBids(bids.filter((bid) => bid.amount > 0 && bid.price > 0));
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 1000)); // handle rate limit
        if (!isActual) return;
      }
    };
    fetchOrderbook();
    return () => {
      isActual = false;
    };
  }, [tokenAddress, address, tab]);

  const handleSubmit = (order: Order) => {
    onSubmit({
      symbol,
      txs: [
        {
          txType:
            tab === "orderbook"
              ? order.type === "offer"
                ? "token:offer:buy"
                : "token:bid:sell"
              : order.type === "offer"
              ? "token:offer:withdraw"
              : "token:bid:withdraw",
          amount: toUnits(
            order.amount,
            // MINA is withdrawn from a bid, tokens in all other cases
            tab !== "orderbook" && order.type === "bid"
              ? MINA_DECIMALS
              : decimals
          ),
          // the highest price for a purchase, the lowest one for a sale
          ...(tab === "orderbook" ? { price: order.chainPrice } : {}),
          tokenAddress,
          sender: tokenState?.adminAddress,
          offerAddress: order.type === "offer" ? order.address : undefined,
          bidAddress: order.type === "bid" ? order.address : undefined,
        } as TokenBuyTransactionParams | TokenSellTransactionParams,
      ],
    });
  };

  if (tab === "withdraw" && !address)
    return (
      <p className="text-center dark:text-jacarta-300">
        Connect your wallet to see your offers and bids.
      </p>
    );

  return (
    <div>
      {isLoaded ? (
        <div className="flex items-center justify-center">
          <Orderbook
            bids={bids}
            offers={offers}
            bidSymbol={tab === "withdraw" ? "MINA" : symbol}
            offerSymbol={symbol}
            priceSymbol={"MINA"}
            tab={tab}
            enableButtons={tokenState !== undefined}
            onSubmit={handleSubmit}
            offersTitle={tab === "withdraw" ? "My Offers" : "Offers"}
            bidsTitle={tab === "withdraw" ? "My Bids" : "Bids"}
          />
        </div>
      ) : (
        <div className="mb-2 flex items-left">
          <span className="mr-2 min-w-[14rem] dark:text-jacarta-300">
            Loading...
          </span>
        </div>
      )}
    </div>
  );
}
