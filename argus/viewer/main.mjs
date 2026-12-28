import { showReport } from "./page.mjs";

showReport(document.getElementById("root"), JSON.parse(document.getElementById("argus-report-data").textContent));
