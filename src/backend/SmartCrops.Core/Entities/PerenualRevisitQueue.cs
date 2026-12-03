namespace SmartCrops.Core.Entities;

/// <summary>
/// SMA-103 — a persisted retry queue for Perenual resources that failed
/// <i>transiently</i> during the catalogue aspiration (a truncated/throttled body,
/// 5xx, 429, transport flap). Decouples cursor advance from transient resolution:
/// the forward sweep enqueues a transient id here and advances PAST it (instead of
/// pinning the cursor and re-hammering the same throttled cluster), then a spaced
/// <c>revisit</c> pass drains the queue one id at a time.
///
/// <para>One row per (<see cref="Endpoint"/>, <see cref="ResourceId"/>) — the SAME
/// logical endpoint values as <see cref="PerenualRawCache"/> (<c>"species-details"</c>
/// / <c>"care-guide"</c>; the <c>list</c> phase is not queued). There is deliberately
/// <b>no</b> foreign key to <see cref="PerenualRawCache"/>: by construction a
/// transient failure writes NO cache row, so a FK would have nothing to point at and
/// would break the enqueue. A non-null <see cref="ResolvedAt"/> means a revisit
/// pass captured the resource (success) or proved it gone (404/410, or the 200 +
/// HTML placeholder); a null one means the row still waits for a revisit pass,
/// which is what retries it. A forward sweep retries the id only when it does not
/// skip an existing cache row, and never resolves this row: an id a sweep
/// captures stays queued until a revisit pass resolves it.</para>
/// </summary>
public class PerenualRevisitQueue
{
    public Guid Id { get; set; }

    /// <summary>
    /// Logical endpoint family, matching <see cref="PerenualRawCache.Endpoint"/>:
    /// <c>"species-details"</c> or <c>"care-guide"</c>. Unique together with
    /// <see cref="ResourceId"/>.
    /// </summary>
    public required string Endpoint { get; set; }

    /// <summary>The Perenual species id (string-typed, mirroring the raw cache key).</summary>
    public required string ResourceId { get; set; }

    /// <summary>Starts at 1 on the first enqueue; incremented by each later enqueue, each
    /// bump and each resolution of the row. Never negative.</summary>
    public int Attempts { get; set; }

    /// <summary>
    /// HTTP status written by the last enqueue, bump or resolution of the row. An
    /// enqueue or a bump writes the error status of an upstream fault (any status
    /// but 404/410, e.g. 401, 403, 429, 5xx), or <c>null</c> when the attempt kept
    /// no status: a transport failure, a timeout, a 200 whose JSON body is truncated
    /// or malformed, or an unexpected throw. A resolution writes 200 for a capture,
    /// 404/410 for a proven gap, or the sentinel 0 for the 200+HTML deleted-id
    /// placeholder.
    /// </summary>
    public int? LastHttpStatus { get; set; }

    /// <summary>Short diagnostic written with <see cref="LastHttpStatus"/>: the failure
    /// category on an enqueue or a bump, <c>null</c> on a resolution — never a body
    /// or key.</summary>
    public string? LastError { get; set; }

    /// <summary>UTC timestamp the resource was first enqueued.</summary>
    public DateTime FirstSeenAt { get; set; }

    /// <summary>UTC timestamp of the last enqueue, bump or resolution of the row.</summary>
    public DateTime LastAttemptAt { get; set; }

    /// <summary>
    /// UTC timestamp the resource was resolved (captured or proven gone) during a
    /// revisit pass. <c>null</c> while the row waits for a revisit pass — the drain
    /// query and the StillPending count both filter on <c>ResolvedAt IS NULL</c>.
    /// </summary>
    public DateTime? ResolvedAt { get; set; }
}
