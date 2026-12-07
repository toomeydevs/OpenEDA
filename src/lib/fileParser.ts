import Papa from "papaparse";
import * as XLSX from "xlsx";

const MAX_REMOTE_FILE_SIZE = 20 * 1024 * 1024;
const REMOTE_FETCH_TIMEOUT_MS = 15_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateRows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value) || !value.every(isRecord)) {
    throw new Error("The source must contain an array of objects.");
  }
  return value;
}

export function parseCSV(file: File | string): Promise<Record<string, unknown>[]> {
  return new Promise((resolve, reject) => {
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: "greedy",
      dynamicTyping: true,
      complete: (result) => {
        if (result.errors.length > 0) {
          const firstError = result.errors[0];
          reject(
            new Error(
              `Unable to parse CSV: ${firstError.message} (row ${firstError.row ?? "unknown"}).`
            )
          );
          return;
        }

        try {
          resolve(validateRows(result.data));
        } catch (error) {
          reject(error);
        }
      },
      error: (error) => reject(new Error(`Unable to read CSV: ${error.message}`)),
    });
  });
}

export function parseExcel(file: File): Promise<Record<string, unknown>[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (event) => {
      try {
        if (!(event.target?.result instanceof ArrayBuffer)) {
          throw new Error("The selected Excel file could not be read.");
        }

        const workbook = XLSX.read(new Uint8Array(event.target.result), {
          type: "array",
        });
        const firstSheetName = workbook.SheetNames[0];

        if (!firstSheetName) {
          throw new Error("The Excel workbook does not contain any worksheets.");
        }

        const worksheet = workbook.Sheets[firstSheetName];
        const rows = XLSX.utils.sheet_to_json<unknown>(worksheet, {
          defval: null,
          raw: true,
        });

        resolve(validateRows(rows));
      } catch (error) {
        reject(
          error instanceof Error
            ? error
            : new Error("Unable to parse the selected Excel file.")
        );
      }
    };

    reader.onerror = () => reject(new Error("Unable to read the selected Excel file."));
    reader.onabort = () => reject(new Error("Reading the selected Excel file was cancelled."));
    reader.readAsArrayBuffer(file);
  });
}

export async function parseFile(file: File): Promise<Record<string, unknown>[]> {
  const extension = file.name.split(".").pop()?.toLowerCase();

  if (extension === "csv") return parseCSV(file);
  if (extension === "xlsx" || extension === "xls") return parseExcel(file);

  throw new Error("Unsupported file format. Please upload a CSV or Excel file.");
}

function extractJsonRows(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return validateRows(value);

  if (isRecord(value)) {
    const arrayValue = Object.values(value).find(Array.isArray);
    if (arrayValue) return validateRows(arrayValue);
  }

  throw new Error("The fetched JSON must contain an array of objects.");
}

export async function fetchDataFromUrl(
  url: string
): Promise<{ data: Record<string, unknown>[]; filename: string }> {
  let parsedUrl: URL;

  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error("Please provide a valid URL.");
  }

  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    throw new Error("Only HTTP and HTTPS URLs are supported.");
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    REMOTE_FETCH_TIMEOUT_MS
  );

  try {
    const response = await fetch(parsedUrl.toString(), {
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch data: ${response.status} ${response.statusText}`);
    }

    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_REMOTE_FILE_SIZE) {
      throw new Error("The remote file is too large. Maximum supported size is 20 MB.");
    }

    const filename = decodeURIComponent(
      parsedUrl.pathname.split("/").pop() || "fetched_data"
    );
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    const isJson =
      contentType.includes("application/json") ||
      parsedUrl.pathname.toLowerCase().endsWith(".json");

    const body = await response.text();
    if (new Blob([body]).size > MAX_REMOTE_FILE_SIZE) {
      throw new Error("The remote file is too large. Maximum supported size is 20 MB.");
    }

    if (isJson) {
      const json: unknown = JSON.parse(body);
      const data = extractJsonRows(json);
      return {
        data,
        filename: filename.toLowerCase().endsWith(".json")
          ? filename
          : `${filename}.json`,
      };
    }

    const data = await parseCSV(body);
    return {
      data,
      filename: filename.toLowerCase().endsWith(".csv")
        ? filename
        : `${filename}.csv`,
    };
  } catch (error: unknown) {
    if (controller.signal.aborted) {
      throw new Error("The request timed out. Please try again.");
    }

    if (error instanceof SyntaxError) {
      throw new Error("The remote server returned invalid JSON.");
    }

    if (error instanceof TypeError) {
      throw new Error(
        "Network error or CORS issue. Make sure the URL is public and allows cross-origin requests."
      );
    }

    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
