# studio: the project's data and engine, from an R notebook.
#
#   sales <- studio::table("sales")                 # the latest version (or version = 4)
#   studio::tables()                                # every table and its current version
#   out <- studio::sql("SELECT region, SUM(amount) AS revenue FROM sales GROUP BY 1")
#   studio::save(sales, "sales", "Removed test rows")   # a new version, seen by the studio at once
#   res <- studio::run("stats.compare", table = "sales", a = "tenure", b = "churned")
#
# The kernel holds a key for its own workspace only. Reads are noted so the notebook can
# warn when a table changes after a cell used it; a save builds on the version read here.

.studio <- new.env(parent = emptyenv())
.studio$read <- list()

.engine <- function() {
  url <- sub("/+$", "", Sys.getenv("STUDIO_ENGINE_URL"))
  key <- Sys.getenv("STUDIO_WORKSPACE_TOKEN")
  if (!nzchar(url) || !nzchar(key)) stop("This kernel isn't connected to a studio workspace.", call. = FALSE)
  list(url = url, headers = httr::add_headers(`X-Workspace-Token` = key,
                                              `X-Engine-User` = paste0("notebook:", Sys.getenv("STUDIO_SESSION"))))
}

.fail <- function(res) {
  if (httr::status_code(res) >= 400) {
    detail <- tryCatch(jsonlite::fromJSON(httr::content(res, "text", encoding = "UTF-8"))$detail, error = function(e) NULL)
    stop(if (is.null(detail)) paste("The engine answered", httr::status_code(res)) else detail, call. = FALSE)
  }
  invisible(res)
}

.json <- function(method, path, body = NULL) {
  e <- .engine()
  res <- if (is.null(body)) httr::VERB(method, paste0(e$url, path), e$headers, httr::timeout(3600))
         else httr::VERB(method, paste0(e$url, path), e$headers, httr::timeout(3600),
                         body = jsonlite::toJSON(body, auto_unbox = TRUE, null = "null"), httr::content_type_json())
  .fail(res)
  jsonlite::fromJSON(httr::content(res, "text", encoding = "UTF-8"), simplifyVector = TRUE)
}

.note <- function(kind, record) {
  d <- Sys.getenv("STUDIO_STATE_DIR")
  if (nzchar(d)) cat(jsonlite::toJSON(record, auto_unbox = TRUE), "\n", sep = "", file = file.path(d, paste0(kind, ".jsonl")), append = TRUE)
}

.q <- function(x) utils::URLencode(x, reserved = TRUE)

#' Every table in the project with its current version.
tables <- function() {
  cat <- .json("GET", "/v2/catalog")
  d <- cat$datasets
  if (length(d) == 0) return(data.frame(table = character(), version = integer()))
  data.frame(table = d$name, version = d$head, stringsAsFactors = FALSE)
}

#' A table as a data frame: the latest version, or the one you name.
table <- function(name, version = NULL) {
  e <- .engine()
  path <- paste0("/v2/catalog/datasets/", .q(name), "/data?format=csv", if (!is.null(version)) paste0("&version=", as.integer(version)) else "")
  res <- httr::GET(paste0(e$url, path), e$headers, httr::timeout(3600))
  .fail(res)
  v <- as.integer(httr::headers(res)[["x-catalog-version"]])
  .studio$read[[name]] <- v
  # A version asked for by number is kept on purpose: the notebook won't call it out of date.
  .note("reads", list(name = name, version = v, kept = !is.null(version)))
  utils::read.csv(text = httr::content(res, "text", encoding = "UTF-8"), stringsAsFactors = FALSE, check.names = FALSE)
}

#' Every version of a table.
history <- function(name) {
  d <- .json("GET", paste0("/v2/catalog/datasets/", .q(name)))
  d$versions[, intersect(c("version", "label", "surface", "createdAt", "rows"), names(d$versions))]
}

#' Read-only SQL (DuckDB) over every table in the project.
sql <- function(query, limit = 10000) {
  r <- .json("POST", "/v2/catalog/query", list(sql = query, limit = limit))
  for (n in names(r$read)) { .studio$read[[n]] <- r$read[[n]]; .note("reads", list(name = n, version = r$read[[n]])) }
  if (isTRUE(r$truncated)) message("Showing the first ", limit, " rows.")
  if (length(r$rows) == 0) return(as.data.frame(setNames(replicate(length(r$columns), logical(), simplify = FALSE), r$columns)))
  as.data.frame(r$rows, check.names = FALSE)[, r$columns, drop = FALSE]
}

#' Saves a data frame as a new version of a table (refused if it changed since you read it, unless force = TRUE).
save <- function(df, name, label = "Saved from a notebook", force = FALSE) {
  stopifnot(is.data.frame(df))
  e <- .engine()
  tmp <- tempfile(fileext = ".csv")
  on.exit(unlink(tmp))
  utils::write.csv(df, tmp, row.names = FALSE)
  res <- httr::POST(paste0(e$url, "/v2/datasets/upload"), e$headers, httr::timeout(3600),
                    body = list(name = name, file = httr::upload_file(tmp, type = "text/csv")), encode = "multipart")
  .fail(res)
  meta <- jsonlite::fromJSON(httr::content(res, "text", encoding = "UTF-8"))
  base <- .studio$read[[name]]
  if (is.null(base)) base <- tryCatch(.json("GET", paste0("/v2/catalog/datasets/", .q(name)))$head, error = function(err) NULL)
  cell <- tryCatch(jsonlite::fromJSON(file.path(Sys.getenv("STUDIO_STATE_DIR"), "cell.json")), error = function(err) list())
  others <- .studio$read[setdiff(names(.studio$read), name)]
  body <- list(dataset_id = meta$id, base = base, label = label, surface = "notebook",
               origin = paste0("kernel-", Sys.getenv("STUDIO_SESSION")), force = force,
               inputs = if (length(others)) others else structure(list(), names = character(0)))
  # How it was made: the cell's code, and every other table this notebook read (lineage).
  if (!is.null(cell$code)) {
    body$code <- cell$code
    body$code_language <- "r"
    body$operation <- list(kind = "notebook-cell", notebook = cell$notebook, cell = cell$cell)
  }
  v <- .json("POST", paste0("/v2/catalog/datasets/", .q(name), "/versions"), body)
  .studio$read[[name]] <- v$version
  .note("writes", list(name = name, version = v$version, rows = meta$rows))
  message("Saved ", name, " version ", v$version, " (", meta$rows, " rows). The studio sees it now.")
  invisible(list(name = name, version = v$version, rows = meta$rows))
}

#' Runs one of the engine's analyses on a table; returns its full result as a list.
run <- function(capability, table = NULL, version = NULL, ...) {
  params <- list(...)
  if (!length(params)) params <- structure(list(), names = character(0))
  body <- list(params = params, mode = "sync")
  cell <- tryCatch(jsonlite::fromJSON(file.path(Sys.getenv("STUDIO_STATE_DIR"), "cell.json")), error = function(err) list())
  tags <- c(if (!is.null(cell$notebook)) paste0("notebook:", cell$notebook), if (!is.null(cell$cell)) paste0("cell:", cell$cell))
  if (length(tags)) body$tags <- I(tags)
  if (!is.null(table)) {
    rec <- .json("GET", paste0("/v2/catalog/datasets/", .q(table), if (!is.null(version)) paste0("?version=", as.integer(version)) else ""))
    cur <- if (is.null(version)) rec$current else rec
    body$dataset_id <- cur$datasetId
    .studio$read[[table]] <- cur$version
    .note("reads", list(name = table, version = cur$version, kept = !is.null(version)))
  }
  r <- .json("POST", paste0("/v2/run/", .q(capability)), body)
  r$result
}
