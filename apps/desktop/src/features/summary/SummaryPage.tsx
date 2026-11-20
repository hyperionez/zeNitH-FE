import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function SummaryPage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Ringkasan</CardTitle>
        <CardDescription>
          Posisi, saldo, dan alokasi portofolio akan tampil di sini.
        </CardDescription>
      </CardHeader>
    </Card>
  );
}
