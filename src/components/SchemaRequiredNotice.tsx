import { Database } from "lucide-react";

interface SchemaRequiredNoticeProps {
  errorMessage?: string | null;
}

export function SchemaRequiredNotice({
  errorMessage,
}: SchemaRequiredNoticeProps) {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-amber-950">
      <div className="flex items-start gap-3">
        <Database className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
        <div className="space-y-2 text-sm">
          <h2 className="font-semibold">
            กรุณารัน Full Database Migration ใน Supabase ก่อนใช้งาน
          </h2>
          <p className="text-amber-900">
            เปิด <strong>Supabase Dashboard → SQL Editor</strong> แล้วนำไฟล์{" "}
            <code className="rounded bg-amber-100 px-1.5 py-0.5 text-xs">
              supabase/migrations/001_full_schema.sql
            </code>{" "}
            ไปวางและกด Run จากนั้นรีเฟรชหน้านี้ครับ
          </p>
          {errorMessage && (
            <p className="text-xs text-amber-800">รายละเอียด: {errorMessage}</p>
          )}
        </div>
      </div>
    </div>
  );
}
