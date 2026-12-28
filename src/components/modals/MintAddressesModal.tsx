import React from "react";
import { MintAddress } from "@/tokens/lib/token";
import { AddressesModal } from "@/components/token/AddressesModal";

export interface MintAddressesModalProps {
  onSubmit: (mintAddresses: MintAddress[]) => void;
}

export function MintAddressesModal({ onSubmit }: MintAddressesModalProps) {
  return (
    <AddressesModal
      onSubmit={onSubmit}
      title="Mint addresses"
      buttonText="Save"
    />
  );
}
