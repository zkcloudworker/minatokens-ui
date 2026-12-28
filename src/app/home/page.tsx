import TokenFooter from "@/components/footer/TokenFooter";
//import TokenHeader from "@/components/headers/TokenHeader";
import TokenList from "@/components/home/TokenList";
import Process from "@/components/home/Process";
// import { getSiteName } from "@/lib/chain";
import { FC } from "react";

// export const metadata = {
//   title: `${getSiteName()} | Launchpad`,
// };

const HomeToken: FC = () => {
  return (
    <>
      {/* <TokenHeader showSearch={true} /> */}
      <main className="mt-36">
        <TokenList
          title={"Trending"}
          showIcon={true}
          initialNumberOfItems={4}
          key="home-list"
          showButtons={false}
        />
        <Process />
      </main>
      <TokenFooter />
    </>
  );
};

export default HomeToken;
