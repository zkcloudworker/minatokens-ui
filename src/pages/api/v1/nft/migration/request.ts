import { apiHandler } from "@/lib/api/api";
import {
  type ClassicMigrationRequestParams,
  type ClassicMigrationRequestResponse,
  requestClassicMigration,
} from "@/lib/api/nft/migration";

export default apiHandler<
  ClassicMigrationRequestParams,
  ClassicMigrationRequestResponse
>({
  name: "migration:request",
  handler: requestClassicMigration,
});
