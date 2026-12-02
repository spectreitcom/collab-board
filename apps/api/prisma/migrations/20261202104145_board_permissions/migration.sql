-- CreateEnum
CREATE TYPE "board_role" AS ENUM ('EDITOR', 'COMMENTER', 'VIEWER');

-- CreateTable
CREATE TABLE "board_permissions" (
    "board_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "board_role" NOT NULL,
    "granted_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "board_permissions_pkey" PRIMARY KEY ("board_id","user_id")
);

-- CreateIndex
CREATE INDEX "board_permissions_user_id_idx" ON "board_permissions"("user_id");

-- AddForeignKey
ALTER TABLE "board_permissions" ADD CONSTRAINT "board_permissions_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
