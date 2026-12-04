// Unit tests for spreadsheet → lead helpers.  Run: npx tsx scripts/test-sheets.ts
import { googleCsvUrl, guessMapping, parseCsv, rowKey, rowToLead } from "../src/lib/sheets";

let pass = 0, fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : `  — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
};
eq("csv with quotes, commas & new lines", parseCsv('Name,Note\r\n"Roy, Amit","said ""hi""\nthen left"\r\n\r\nX,Y'), [["Name", "Note"], ["Roy, Amit", 'said "hi"\nthen left'], ["X", "Y"]]);
eq("edit link → csv export", googleCsvUrl("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit#gid=778")?.csvUrl, "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/export?format=csv&gid=778");
eq("published link → csv", googleCsvUrl("https://docs.google.com/spreadsheets/d/e/2PACX-abc_DEF/pubhtml")?.csvUrl, "https://docs.google.com/spreadsheets/d/e/2PACX-abc_DEF/pub?output=csv");
eq("non-Google link rejected", googleCsvUrl("https://evil.example.com/spreadsheets/d/123456789012345678901/edit"), null);
const H = ["Timestamp", "Customer Name", "Contact Number", "Email ID", "Destination", "No of Persons", "Kids", "Travel Month", "Budget", "Remarks", "Hotel type"];
const m = guessMapping(H);
eq("guess mapping", m, { email: "Email ID", phone: "Contact Number", children: "Kids", adults: "No of Persons", travelDate: "Travel Month", budget: "Budget", destination: "Destination", name: "Customer Name", notes: "Remarks" });
const l = rowToLead(H, ["1/12/2026", "Souvik Das", "+91 98300 12345 / 9000000000", "SOUVIK@MAIL.COM", "Kashmir", "4 adults", "1", "March", "₹1.2 lakh", "Honeymoon", "3 star"], m);
eq("row → lead", [l.name, l.phone, l.email, l.adults, l.children, l.budget], ["Souvik Das", "919830012345", "souvik@mail.com", 4, 1, 120000]);
eq("unmapped columns kept in notes (timestamp skipped)", l.notes, "Honeymoon\nHotel type: 3 star");
eq("row key = phone", rowKey(l), "p:919830012345");
eq("scientific-notation phone from Excel", rowToLead(["Phone"], ["9.8300123E9"], { phone: "Phone" }).phone, "919830012300");
eq("budget 50k", rowToLead(["B"], ["50k"], { budget: "B" }).budget, 50000);
eq("no contact → no key", rowKey(rowToLead(["N"], ["Only name"], { name: "N" })), "");
eq("first + last name", rowToLead(["First Name", "Last Name", "Mobile"], ["Riya", "Sen", "9876543210"], guessMapping(["First Name", "Last Name", "Mobile"])).name, "Riya Sen");
console.log(`\nPASSED ${pass}  FAILED ${fail}`);
process.exit(fail ? 1 : 0);
