import { apiHandler } from "@/lib/api/api";
import {
  CmsDeleteNFTParams,
  CmsDeleteNFTResponse,
  cmsDeleteNFT,
} from "@/lib/api/nft/cms";

export default apiHandler<CmsDeleteNFTParams, CmsDeleteNFTResponse>({
  name: "cms:delete",
  handler: cmsDeleteNFT,
});
