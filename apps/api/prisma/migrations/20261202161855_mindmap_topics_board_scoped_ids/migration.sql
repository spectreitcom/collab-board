/*
  Warnings:

  - The primary key for the `mind_map_topics` table will be changed. If it partially fails, the table could be left without primary key constraint.

*/
-- AlterTable
ALTER TABLE "mind_map_topics" DROP CONSTRAINT "mind_map_topics_pkey",
ADD CONSTRAINT "mind_map_topics_pkey" PRIMARY KEY ("board_id", "id");
