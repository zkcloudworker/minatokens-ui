"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export default function Nav() {
  const pathname = usePathname();
  return (
    <>
      <li className="group">
        <Link
          href="/launch"
          className={`flex items-center justify-between py-3.5 font-display text-base  ${
            "/launch".split("/")[1] === pathname.split("/")[1]
              ? "text-accent dark:text-accent"
              : "text-jacarta-700 dark:text-white"
          }  hover:text-accent focus:text-accent dark:hover:text-accent dark:focus:text-accent lg:px-5`}
        >
          Launch
        </Link>
      </li>

          <li className="group">
            <Link
              href="/explore"
              className={`flex items-center justify-between py-3.5 font-display text-base  ${
                "/explore".split("/")[1] === pathname.split("/")[1]
                  ? "text-accent dark:text-accent"
                  : "text-jacarta-700 dark:text-white"
              }  hover:text-accent focus:text-accent dark:hover:text-accent dark:focus:text-accent lg:px-5`}
            >
              Explore
            </Link>
          </li>

          <li className="group">
            <Link
              href="/api"
              className={`flex items-center justify-between py-3.5 font-display text-base  ${
                "/api".split("/")[1] === pathname.split("/")[1]
                  ? "text-accent dark:text-accent"
                  : "text-jacarta-700 dark:text-white"
              }  hover:text-accent focus:text-accent dark:hover:text-accent dark:focus:text-accent lg:px-5`}
            >
              API
            </Link>
          </li>

      <li className="group">
        <Link
          href="https://docs.minatokens.com"
          target="_blank"
          rel="noopener noreferrer"
          className={`flex items-center justify-between py-3.5 font-display text-base text-jacarta-700 dark:text-white
          hover:text-accent focus:text-accent dark:hover:text-accent dark:focus:text-accent lg:px-5`}
        >
          Docs
        </Link>
      </li>
    </>
  );
}
