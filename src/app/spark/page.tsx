import { SparkView } from "./_view";

export const revalidate = 60;
export const metadata = { title: "Spark calculator", description: "How little spot buying ignites how much leverage, on any rated perp market." };

export default function SparkPage() {
  return <SparkView />;
}
