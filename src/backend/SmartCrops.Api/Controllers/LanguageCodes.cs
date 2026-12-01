namespace SmartCrops.Api.Controllers;

/// <summary>
/// The one place the user-supplied <c>lang</c> query value is normalized —
/// shared by every controller that speaks the unified locale key
/// (<see cref="PlantsController"/>, <see cref="GardensController"/>,
/// <see cref="DashboardController"/>, <see cref="DashboardWeatherController"/>).
/// </summary>
public static class LanguageCodes
{
    // Normalise the user-supplied lang code (default gracefully to "en" for
    // null/empty/whitespace or implausibly long input). Trim + lowercase so
    // "FR" / " fr " match the stored lower-case Language ("fr"). No
    // BadRequest/throw, and no closed list: an unknown code passes through.
    // The common-name lookups fall back to en for it; the weather path sends
    // it to the provider as its lang= parameter, with no fallback of ours.
    // This just keeps the input bounded, canonical, and consistent across
    // endpoints.
    public static string Normalize(string? lang)
    {
        var v = lang?.Trim();
        return string.IsNullOrEmpty(v) || v.Length > 10 ? "en" : v.ToLowerInvariant();
    }
}
