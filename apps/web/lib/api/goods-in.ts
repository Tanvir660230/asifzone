import type { CreateGoodsInInput, FinishGoodsInInput, GoodsInLinesInput, GoodsInListResponse, GoodsInOutcome, UpdateGoodsInInput } from "@clothing-brand/shared";
import { apiFetch } from "../api-client";

/** Goods in (apps/api domain/stock/goods-in.service.ts). Counting itself goes through the count-session calls (stock-count.ts). */
const BASE = "/api/v1/finance/stock/goods-in";

export const goodsInKeys = { list: ["goods-in"] as const };

export const listGoodsIn = () => apiFetch<GoodsInListResponse>(BASE);
export const startGoodsIn = (input: CreateGoodsInInput) => apiFetch<{ id: string }>(BASE, { method: "POST", body: input });
export const updateGoodsIn = (id: string, input: UpdateGoodsInInput) => apiFetch<void>(`${BASE}/${id}`, { method: "PATCH", body: input });
export const setGoodsInLines = (id: string, input: GoodsInLinesInput) => apiFetch<void>(`${BASE}/${id}/lines`, { method: "PUT", body: input });
export const finishGoodsIn = (id: string, input: FinishGoodsInInput) => apiFetch<GoodsInOutcome>(`${BASE}/${id}/finish`, { method: "POST", body: input });
