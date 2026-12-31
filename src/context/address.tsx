import React, { createContext, useState, useEffect } from "react";
import { type AuroProvider, onAuroProvider } from "@/lib/auro-provider";
import { getChain } from "@/lib/chain";
import { getWalletInfo } from "@/lib/wallet";
const chainId = getChain();

interface AddressProviderProps {
  children: React.ReactNode;
}

interface AddressContextType {
  address: string | undefined;
  setAddress: React.Dispatch<React.SetStateAction<string | undefined>>;
}

export const AddressContext = createContext<AddressContextType>({
  address: undefined,
  setAddress: () => {},
});

export const AddressProvider: React.FC<AddressProviderProps> = ({
  children,
}) => {
  const [address, setAddress] = useState<string | undefined>(undefined);

  function addressChanged(accounts: string[]) {
    setAddress(accounts.length > 0 ? accounts[0] : undefined);
  }

  async function networkChanged(network: { networkID: string }) {
    if (network.networkID !== chainId) {
      setAddress(undefined);
    } else {
      setAddress((await getWalletInfo()).address);
    }
  }

  useEffect(() => {
    let mina: AuroProvider | undefined;
    const stopWaiting = onAuroProvider((provider) => {
      mina = provider;
      mina.on?.("accountsChanged", addressChanged);
      mina.on?.("chainChanged", networkChanged);
    });
    return () => {
      stopWaiting();
      mina?.removeListener?.("accountsChanged", addressChanged);
      mina?.removeListener?.("chainChanged", networkChanged);
    };
  }, []);

  return (
    <AddressContext.Provider value={{ address, setAddress }}>
      {children}
    </AddressContext.Provider>
  );
};
