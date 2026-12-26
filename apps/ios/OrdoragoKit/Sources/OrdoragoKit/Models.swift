import Foundation

/// An order's state, as the server names it (CLAUDE.md rule 1).
public enum OrderStatus: String, Sendable, Equatable {
  case waiting = "WAITING"
  case ready = "READY"
  case collected = "COLLECTED"
  case cancelled = "CANCELLED"
  case expired = "EXPIRED"
  /// A status this version doesn't know: the screen keeps what it shows.
  case unknown
}

extension OrderStatus: Decodable {
  public init(from decoder: any Decoder) throws {
    let raw = try decoder.singleValueContainer().decode(String.self)
    self = OrderStatus(rawValue: raw) ?? .unknown
  }
}

/// The only shape of an order a customer receives (apps/api/src/customer-view.ts).
public struct OrderView: Decodable, Sendable, Equatable {
  public struct BranchSummary: Decodable, Sendable, Equatable {
    public var code: String?
    public var name: String
    public var logoUrl: String?
    public var pickupText: String
  }

  public var number: String
  public var status: OrderStatus
  public var acknowledged: Bool
  public var recalled: Bool
  public var queuePosition: Int?
  public var cancelReason: String?
  public var branch: BranchSummary
  /// When the order was placed (ISO 8601), for the order card's waiting time.
  public var since: String?
  /// The customer's own 1-5 star rating once COLLECTED; nil before one is given.
  public var rating: Int?

  public var sinceDate: Date? {
    guard let since else { return nil }
    return (try? Date(since, strategy: .iso8601.year().month().day().time(includingFractionalSeconds: true)))
      ?? (try? Date(since, strategy: .iso8601))
  }
}

/// A branch's public details (`GET /v1/public/branches/:code`).
public struct Branch: Decodable, Sendable, Equatable {
  public var code: String
  public var name: String
  public var logoUrl: String?
  public var pickupText: String
  public var defaultLocale: String
  public var languages: [String]
  /// Shown after collecting (docs/design/review-links.html); absent from older servers.
  public var links: BranchLinks?
  /// The one printed code finds the order itself (decision 63); absent from older servers.
  public var scan: Bool?
  /// Only phones inside the restaurant (decision 72).
  public var near: Bool?

  /// The restaurant's own logo, over HTTPS only.
  public var logo: URL? {
    guard let url = logoUrl.flatMap({ URL(string: $0) }), url.scheme == "https" else { return nil }
    return url
  }
}

/// A location's public links, checked by the API (packages/shared/src/links.ts).
public struct BranchLinks: Decodable, Sendable, Equatable {
  public var review: String?
  public var instagram: String?
  public var facebook: String?
  public var tiktok: String?
  public var website: String?

  public init(
    review: String? = nil, instagram: String? = nil, facebook: String? = nil,
    tiktok: String? = nil, website: String? = nil
  ) {
    self.review = review
    self.instagram = instagram
    self.facebook = facebook
    self.tiktok = tiktok
    self.website = website
  }
}

/// Only https links are ever opened (the API checks them too).
public func safeLinkURL(_ text: String?) -> URL? {
  guard let text, let url = URL(string: text), url.scheme?.lowercased() == "https",
    let host = url.host(), !host.isEmpty
  else { return nil }
  return url
}

/// One of the restaurant's pages, in the order the customer page shows them.
public struct SocialLink: Sendable, Equatable, Identifiable {
  public enum Kind: String, Sendable, CaseIterable { case instagram, facebook, tiktok, website }
  public var kind: Kind
  public var url: URL
  public var id: Kind { kind }
}

/// What the collected screen offers. A Google review and the stars never show together:
/// asking for stars and then sending only happy customers to Google is "review gating",
/// which Google forbids.
public enum Invitation: Sendable, Equatable {
  /// The Google Maps review button, then the restaurant's pages.
  case review(URL, social: [SocialLink])
  /// No review link: private 1-5 stars for the owner, then the restaurant's pages.
  case stars(social: [SocialLink])

  public init(_ links: BranchLinks?) {
    let links = links ?? BranchLinks()
    let social = SocialLink.Kind.allCases.compactMap { kind -> SocialLink? in
      let text: String? =
        switch kind {
        case .instagram: links.instagram
        case .facebook: links.facebook
        case .tiktok: links.tiktok
        case .website: links.website
        }
      return safeLinkURL(text).map { SocialLink(kind: kind, url: $0) }
    }
    if let review = safeLinkURL(links.review) {
      self = .review(review, social: social)
    } else {
      self = .stars(social: social)
    }
  }

  public var social: [SocialLink] {
    switch self {
    case .review(_, let social), .stars(let social): social
    }
  }
}

/// What connecting with a number returns: the order's private token and its view.
public struct Connection: Decodable, Sendable, Equatable {
  public var token: String
  public var order: OrderView
}

/// One message of the live stream.
public enum OrderUpdate: Sendable, Equatable {
  case order(OrderView)
  case ping
  /// The order is over for good: stop following.
  case end
}
