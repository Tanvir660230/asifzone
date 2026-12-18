import { ListPage } from "@/components/admin/patterns/list-page";
import { TonightBoard } from "@/components/admin/print/tonight-board";

/** Orders › Tonight's packing (docs/WAREHOUSE_OPERATIONS.md §3.6): goods in, print, pack, hand over — one screen. */
export default function TonightPage() {
  return (
    <ListPage title="Tonight's packing" description="Print what is in stock, find labels printed earlier, pack, hand over." descriptionOnPhone>
      <TonightBoard />
    </ListPage>
  );
}
