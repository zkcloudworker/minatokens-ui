-- AlterTable
-- The address of the user who saved the NFT. Only this user can read it.
ALTER TABLE "NFTCMS" ADD COLUMN "createdBy" TEXT NOT NULL;
