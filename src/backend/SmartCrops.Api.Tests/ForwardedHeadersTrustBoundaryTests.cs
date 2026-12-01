using System.Net;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using SmartCrops.Api.Tests.Infrastructure;

namespace SmartCrops.Api.Tests;

/// <summary>
/// SMA-369 D3 — the forwarded-headers trust boundary, per REQUEST, on Program's
/// real pipeline (<see cref="ForwardedHeadersConfigTests"/> covers the boot).
/// After the forwarded-headers middleware, Connection.RemoteIpAddress feeds
/// the rate-limit partitions and Request.Scheme the OAuth redirect URI and the
/// Secure cookies: only a configured proxy may rewrite them, and by ONE hop.
/// Each request goes through the test server with the direct peer set on the
/// connection, where a real server puts the socket's address; the context the
/// pipeline leaves behind is read back after the response started.
/// </summary>
public class ForwardedHeadersTrustBoundaryTests
{
    private const string ProxyNetwork = "10.0.0.0/8";
    private const string Proxy = "10.0.0.5";
    private const string ForgedClient = "203.0.113.7";

    private static TestWebAppBuilder Host() =>
        new TestWebAppBuilder()
            .WithEnvironment("Testing")
            .WithJwtAuth()
            .WithGoogleOAuth()
            .WithFrontendUrl()
            .WithTrefle()
            .WithPerenual()
            .WithTypesense()
            .WithSmtp();

    /// <summary>
    /// Sends GET /health from <paramref name="peer"/> with the given
    /// X-Forwarded-For (and X-Forwarded-Proto when given), and returns the
    /// request context as the pipeline left it.
    /// </summary>
    private static async Task<HttpContext> SendFromPeerAsync(
        WebApplicationFactory<Program> factory, string peer, string forwardedFor, string? forwardedProto = null)
    {
        var context = await factory.Server.SendAsync(sent =>
        {
            sent.Request.Method = HttpMethods.Get;
            sent.Request.Path = "/health";
            sent.Connection.RemoteIpAddress = IPAddress.Parse(peer);
            sent.Request.Headers["X-Forwarded-For"] = forwardedFor;
            if (forwardedProto is not null)
            {
                sent.Request.Headers["X-Forwarded-Proto"] = forwardedProto;
            }
        });
        // The request reached the endpoint: the whole pipeline ran.
        Assert.Equal(StatusCodes.Status200OK, context.Response.StatusCode);
        return context;
    }

    [Fact]
    public async Task PeerOutsideTheKnownNetwork_ForgedHeaders_ChangeNeitherAddressNorScheme()
    {
        // Anyone can send X-Forwarded-*: from a peer the configuration does
        // not name, they must not move the client address or the scheme.
        await using var factory = Host().WithConfig("ForwardedHeaders:KnownNetworks:0", ProxyNetwork).Build();

        var context = await SendFromPeerAsync(factory, "192.0.2.10", ForgedClient, "https");

        Assert.Equal(IPAddress.Parse("192.0.2.10"), context.Connection.RemoteIpAddress);
        Assert.Equal("http", context.Request.Scheme);
        Assert.Equal(ForgedClient, context.Request.Headers["X-Forwarded-For"].ToString());
    }

    [Fact]
    public async Task PeerInsideTheKnownNetwork_ForwardedHeaders_SetTheClientAddressAndScheme()
    {
        // The configured proxy terminates TLS and names the client: behind
        // it, the client address and the scheme are the forwarded ones.
        await using var factory = Host().WithConfig("ForwardedHeaders:KnownNetworks:0", ProxyNetwork).Build();

        var context = await SendFromPeerAsync(factory, Proxy, ForgedClient, "https");

        Assert.Equal(IPAddress.Parse(ForgedClient), context.Connection.RemoteIpAddress);
        Assert.Equal("https", context.Request.Scheme);
    }

    [Fact]
    public async Task PeerInsideTheKnownNetwork_TwoForwardedAddresses_ConsumesOneHopOnly()
    {
        // ONE trusted hop. The nearest forwarded address is itself inside the
        // trusted network, so only the hop limit stops the walk: the client
        // address is the last entry, and the first stays in the header.
        await using var factory = Host().WithConfig("ForwardedHeaders:KnownNetworks:0", ProxyNetwork).Build();

        var context = await SendFromPeerAsync(factory, Proxy, $"{ForgedClient}, 10.0.0.9");

        Assert.Equal(IPAddress.Parse("10.0.0.9"), context.Connection.RemoteIpAddress);
        Assert.Equal(ForgedClient, context.Request.Headers["X-Forwarded-For"].ToString());
    }

    [Theory]
    [InlineData("127.0.0.1")]
    [InlineData("::1")]
    public async Task LoopbackPeer_KnownNetworkWithoutLoopback_IsNotTrusted(string loopback)
    {
        // The framework seeds KnownNetworks with 127.0.0.0/8 and KnownProxies
        // with ::1. Both are cleared: loopback is trusted only when configured,
        // never as an implicit anchor.
        await using var factory = Host().WithConfig("ForwardedHeaders:KnownNetworks:0", ProxyNetwork).Build();

        var context = await SendFromPeerAsync(factory, loopback, ForgedClient, "https");

        Assert.Equal(IPAddress.Parse(loopback), context.Connection.RemoteIpAddress);
        Assert.Equal("http", context.Request.Scheme);
    }

    [Fact]
    public async Task KnownProxyPeer_ForwardedHeaders_SetTheClientAddressAndScheme()
    {
        // A single proxy is configured as an address, not a network: the
        // same trust follows from it.
        await using var factory = Host().WithConfig("ForwardedHeaders:KnownProxies:0", Proxy).Build();

        var context = await SendFromPeerAsync(factory, Proxy, ForgedClient, "https");

        Assert.Equal(IPAddress.Parse(ForgedClient), context.Connection.RemoteIpAddress);
        Assert.Equal("https", context.Request.Scheme);
    }

    [Fact]
    public async Task NothingConfigured_ForgedHeaders_AreIgnored()
    {
        // With no ForwardedHeaders entry (dev, tests), the direct peer stays
        // authoritative, a loopback peer included.
        await using var factory = Host().Build();

        var context = await SendFromPeerAsync(factory, "127.0.0.1", ForgedClient, "https");

        Assert.Equal(IPAddress.Loopback, context.Connection.RemoteIpAddress);
        Assert.Equal("http", context.Request.Scheme);
        Assert.Equal(ForgedClient, context.Request.Headers["X-Forwarded-For"].ToString());
    }
}
