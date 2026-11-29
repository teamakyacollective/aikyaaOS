-- DropIndex
DROP INDEX "ProjectMember_projectId_userId_key";

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "category" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "type" TEXT;

-- AlterTable
ALTER TABLE "ProjectMember" ADD COLUMN     "role" TEXT NOT NULL DEFAULT 'Member';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "country" TEXT;

-- CreateIndex
CREATE INDEX "ProjectMember_userId_idx" ON "ProjectMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectMember_projectId_userId_role_key" ON "ProjectMember"("projectId", "userId", "role");

