namespace SmartCrops.Api.Controllers;

/// <summary>
/// The one place the user-supplied <c>lang</c> query value is normalized —
/// shared by <see cref="PlantsController"/>, <see cref="GardensController"/>,
/// <see cref="DashboardController"/> and <see cref="DashboardWeatherController"/>.
/// <see cref="PlantFinderController"/> also reads <c>lang</c> but does not call
/// this: it takes the value as sent ("en" when absent) and rejects anything
/// but "en" or "fr".
/// </summary>
public static class LanguageCodes
{
    // Normalise the user-supplied lang code. Null, empty or whitespace-only
    // input, and input longer than 10 characters once trimmed, default
    // gracefully to "en". Anything else is trimmed and lower-cased, so "FR" /
    // " fr " match the stored lower-case Language ("fr"). No BadRequest/throw,
    // and no closed list: within that bound a code passes through, known or
    // not. For a code they do not know, the common-name lookups fall back to
    // en; the weather path sends it to the provider as its lang= parameter,
    // with no fallback of ours. This just keeps the input bounded, canonical,
    // and consistent across the endpoints that call it.
    public static string Normalize(string? lang)
    {
        var v = lang?.Trim();
        return string.IsNullOrEmpty(v) || v.Length > 10 ? "en" : v.ToLowerInvariant();
    }
}
