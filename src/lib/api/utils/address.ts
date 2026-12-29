import "server-only";
import { PublicKey, PrivateKey } from "o1js";

export function checkAddress(address: string | undefined): boolean {
  if (!address || typeof address !== "string") {
    console.error("checkAddress: the address is not a string");
    return false;
  }
  try {
    const publicKey = PublicKey.fromBase58(address);
    if (address !== publicKey.toBase58()) {
      console.log(
        "checkAddress: address is not valid",
        address,
        publicKey.toBase58()
      );
      return false;
    }
    return true;
  } catch (error) {
    // without the value: it can be a private key, pasted by mistake
    console.error("checkAddress: cannot decode the address");
    return false;
  }
}

export function checkPrivateKey(privateKey: string | undefined): boolean {
  if (!privateKey || typeof privateKey !== "string") {
    console.error("checkPrivateKey: the private key is not a string");
    return false;
  }
  try {
    const key = PrivateKey.fromBase58(privateKey);
    if (privateKey !== key.toBase58()) {
      console.log("checkPrivateKey: the private key is not valid");
      return false;
    }
    return true;
  } catch (error) {
    console.error("checkPrivateKey: cannot decode the private key");
    return false;
  }
}
