-- How often staff open each admin page: daily counts per page and admin (additive).
CREATE TABLE "AdminPageView" (
    "day" DATE NOT NULL,
    "nodeId" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminPageView_pkey" PRIMARY KEY ("day","nodeId","adminId")
);

CREATE INDEX "AdminPageView_day_idx" ON "AdminPageView"("day");
