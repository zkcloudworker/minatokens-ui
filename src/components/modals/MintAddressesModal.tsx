/* eslint-disable react/no-unescaped-entities */
import React, { useState } from "react";
import { checkAddress } from "@/actions/info";
import { MintAddress } from "@/tokens/lib/token";
import { AddressesModal } from "@/components/token/AddressesModal";

const initialMintAddresses: MintAddress[] = [
  {
    amount: "",
    address: "",
  },
];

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
