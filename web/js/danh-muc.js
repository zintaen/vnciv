// The page danh-muc.html: the shared catalogue, read-only and static. In a release only while pipeline/catalogue.py says PUBLIC.
import { renderCatalogue } from "./catalogue.js";

renderCatalogue(document.getElementById("catalogue"));
