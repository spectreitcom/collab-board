-- CreateEnum
CREATE TYPE "board_kind" AS ENUM ('WHITEBOARD', 'MIND_MAP');

-- AlterTable
ALTER TABLE "boards" ADD COLUMN     "kind" "board_kind" NOT NULL DEFAULT 'WHITEBOARD';
