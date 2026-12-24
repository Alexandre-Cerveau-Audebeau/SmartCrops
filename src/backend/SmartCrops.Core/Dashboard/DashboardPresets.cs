using System.Diagnostics.CodeAnalysis;

namespace SmartCrops.Core.Dashboard;

/// <summary>
/// One block of a preset: its footprint and whether the level hides it by
/// default. Order comes from the enclosing list, not from a field.
/// </summary>
/// <param name="Key">One of <see cref="DashboardLayout.Blocks"/>.</param>
/// <param name="Size">One of <see cref="DashboardLayout.Sizes"/>.</param>
/// <param name="Hidden">True when the level does not show the block by default.</param>
public record DashboardPresetBlock(string Key, string Size, bool Hidden);

/// <summary>
/// SMA-336 — the three level presets. They come from the frozen design
/// (<c>_spec.md</c> § 8), and each one's own comment says where it stands
/// apart from it: the Novice has no widget, the Gardener has To-do in
/// Large and no Statistics, and the Expert has the band, the Gardens, the
/// Weather, This month, Counts and Statistics in the Full width
/// (<see cref="ExpertPreset"/>). They are also the WIDGETS each formula
/// has (SMA-448, lot F1), and <see cref="FormulaCatalog"/> serves
/// them.
///
/// <para>Every preset lists every block its level permits: a block a level does
/// not show is present and <c>Hidden</c>, so the Customize gallery can offer it
/// back without inventing an entry. And ONLY those (SMA-437 lot 1, PR B, step
/// B1 — pre-flight D4): the blocks of a level ARE those of its preset
/// (<see cref="Permits"/>), and the Key figures band is the Expert's alone —
/// « en tête du preset Expert », in its one size, the Full width (D8). This is
/// also the fallback the API serves when a user has no saved layout, or one
/// stored under an unknown schema version.</para>
///
/// <para>Checked against <c>src/frontend/src/constants/dashboardLayout.reference.json</c>.
/// The client receives the preset with the formula's capabilities, served
/// by <see cref="FormulaCatalog"/> (SMA-448, lot F1).</para>
/// </summary>
public static class DashboardPresets
{
    private const string M = DashboardLayout.Sizes.Medium;
    private const string L = DashboardLayout.Sizes.Large;
    private const string W = DashboardLayout.Sizes.Wide;

    /// <summary>
    /// SMA-448, lot F2 — NO widget: the Novice's page is one card per garden,
    /// not a grid of widgets (V3-01: « Aucun »; contract v3 § 3.1, § 4.3 —
    /// decided by Alexandre on 22/09, 14:53 and 16:39). An empty preset is
    /// what the catalogue serves for it (<see cref="FormulaCatalog"/>: no
    /// widget, no size) and what the controller enforces (R8): a Novice can
    /// store no layout, and a layout stored under the frozen design's Novice
    /// preset — « Météo Moyen, Jardins Moyen, Conseils Petit, Ce mois-ci
    /// Petit », history since this lot — reads as no block, every block being
    /// one the formula does not have.
    /// </summary>
    private static readonly IReadOnlyList<DashboardPresetBlock> NovicePreset = [];

    /// <summary>
    /// Without Statistics since the formulas (SMA-448, lot F1 — R1, V3-01:
    /// « Les statistiques — Non · Non · Oui », « retiré au Jardinier »): a
    /// preset lists the blocks its formula HAS, so the Gardener cannot bring
    /// Statistics back from its gallery, nor save it. Récolte stays, hidden, as
    /// before (Alexandre, 26/09, question 3).
    ///
    /// <para>To-do in Large, where the frozen design has it in Medium. With
    /// To-do in Medium the six visible widgets fill fourteen cells, and
    /// four columns leave half a row empty at the end of the page, under
    /// Counts (SMA-437, lot V3-08). In Large, To-do fills that half row:
    /// no cell empty at one, two or four columns
    /// (`dashboardLayoutGrid.ts`, `emptyCells`).</para>
    /// </summary>
    private static readonly IReadOnlyList<DashboardPresetBlock> GardenerPreset =
    [
        new(DashboardLayout.Blocks.Weather, M, false),
        new(DashboardLayout.Blocks.Gardens, L, false),
        new(DashboardLayout.Blocks.Tips, M, false),
        new(DashboardLayout.Blocks.Month, M, false),
        new(DashboardLayout.Blocks.Todo, L, false),
        new(DashboardLayout.Blocks.Counters, M, false),
        new(DashboardLayout.Blocks.Harvest, L, true),
    ];

    /// <summary>
    /// Written by hand (pre-flight D8), one line per widget. The band
    /// first, in the Full width; then, where the frozen design has the
    /// eight in Large: the Gardens (SMA-448, lot F5-b) and the Weather
    /// (SMA-437, lot V3-08, step S5, A-15) in the Full width, Tips in
    /// Large, To-do and Harvest in Medium, and This month, Counts and
    /// Statistics in the Full width. What an account
    /// arriving at the Expert formula without a layout of its own reads, and
    /// what « Réinitialiser » brings back; a stored layout does not change.
    ///
    /// <para>WITHOUT A HOLE (SMA-437, lot V3-08): the Gardens follow the
    /// band, then the Weather in the Full width — every city side by side —
    /// because a Weather in Large placed before the Gardens holds two rows
    /// the Gardens cannot share. Tips in Large has To-do and Harvest in
    /// Medium one above the other beside it; with the three Full widths
    /// after them, no cell is empty at one, two or four columns
    /// (`dashboardLayoutGrid.ts`, `emptyCells`). Each widget stays the
    /// user's to shrink.</para>
    /// </summary>
    private static readonly IReadOnlyList<DashboardPresetBlock> ExpertPreset =
    [
        new(DashboardLayout.Blocks.KeyFigures, W, false),
        new(DashboardLayout.Blocks.Gardens, W, false),
        new(DashboardLayout.Blocks.Weather, W, false),
        new(DashboardLayout.Blocks.Tips, L, false),
        new(DashboardLayout.Blocks.Todo, M, false),
        new(DashboardLayout.Blocks.Harvest, M, false),
        new(DashboardLayout.Blocks.Month, W, false),
        new(DashboardLayout.Blocks.Counters, W, false),
        new(DashboardLayout.Blocks.Stats, W, false),
    ];

    /// <summary>
    /// The preset for a level. An unknown level falls back to
    /// <see cref="DashboardLayout.DefaultLevel"/> rather than throwing: a stored
    /// document must never be able to make a read fail.
    /// </summary>
    public static IReadOnlyList<DashboardPresetBlock> For(string? level) => level switch
    {
        DashboardLayout.Levels.Novice => NovicePreset,
        DashboardLayout.Levels.Expert => ExpertPreset,
        _ => GardenerPreset,
    };

    /// <summary>
    /// Whether <paramref name="level"/> has the block <paramref name="key"/> at
    /// all — whether its preset lists it (pre-flight D4). The minimal right of a
    /// level the controller checks: a block it does not permit is refused on
    /// write and dropped on read. An unknown level reads as the default one, as
    /// <see cref="For"/> does. The client reads the same answer in the widgets
    /// the formula's capabilities list (SMA-448).
    /// </summary>
    public static bool Permits(string? level, string key) =>
        For(level).Any(block => block.Key == key);

    /// <summary>
    /// True when the level is one this server knows. Annotated so the compiler
    /// narrows <paramref name="level"/> to non-null at the call site.
    /// </summary>
    public static bool IsKnownLevel([NotNullWhen(true)] string? level) =>
        level is not null && DashboardLayout.Levels.All.Contains(level);
}
