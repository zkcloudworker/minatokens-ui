-- The table held encrypted keys for the Mesa upgrade. This version does not use it.
-- A database with rows in it is the old one, which must stay unchanged.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "MesaPrivateKey") THEN
    RAISE EXCEPTION 'MesaPrivateKey has rows. This is the old database, it must not be changed.';
  END IF;
END
$$;

-- DropTable
DROP TABLE "MesaPrivateKey";

-- DropEnum
DROP TYPE "MesaAccountType";

-- DropEnum
DROP TYPE "MesaKeyOperation";
