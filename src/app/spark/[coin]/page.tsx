import { notFound } from "next/navigation";
import { getBoard } from "@/lib/data";
import { SparkView } from "../_view";

export const revalidate = 60;
export async function generateStaticParams() {
  const b = await getBoard();
  return (b?.slats ?? []).map((s) => ({ coin: s.coin }));
}
export async function generateMetadata({ params }: { params: Promise<{ coin: string }> }) {
  const { coin } = await params;
  return { title: `${coin.toUpperCase()} spark calculator` };
}

export default async function SparkCoin({ params }: { params: Promise<{ coin: string }> }) {
  const { coin } = await params;
  const b = await getBoard();
  if (!b?.slats.some((s) => s.coin === coin)) notFound();
  return <SparkView pick={coin} />;
}
