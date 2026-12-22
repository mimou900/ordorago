import Foundation
import Testing
@testable import OrdoragoKit

/// After collecting (docs/design/review-links.html): the branch's links, the invitation the
/// screen shows, and the private star rating.
struct LinksTests {
  @Test func `the branch's links are read, and an older server without them still works`() throws {
    let json = """
      {"code":"gbd7byn4","name":"Kepykla","logoUrl":null,"pickupText":"Counter",
       "defaultLocale":"lt","languages":["lt"],
       "links":{"review":"https://g.page/r/abc/review","instagram":null,"facebook":null,
       "tiktok":"https://www.tiktok.com/@kepykla","website":null}}
      """
    let branch = try JSONDecoder().decode(Branch.self, from: Data(json.utf8))
    #expect(branch.links == BranchLinks(review: "https://g.page/r/abc/review",
                                        tiktok: "https://www.tiktok.com/@kepykla"))
    let old = """
      {"code":"gbd7byn4","name":"Kepykla","logoUrl":null,"pickupText":"Counter",
       "defaultLocale":"lt","languages":["lt"]}
      """
    #expect(try JSONDecoder().decode(Branch.self, from: Data(old.utf8)).links == nil)
  }

  @Test func `the order's own rating is read`() throws {
    let json = ModelsTests.preparing.replacingOccurrences(
      of: "\"status\":\"WAITING\"", with: "\"status\":\"COLLECTED\",\"rating\":4")
    #expect(try JSONDecoder().decode(OrderView.self, from: Data(json.utf8)).rating == 4)
  }

  @Test(arguments: [
    ("https://g.page/r/abc/review", true),
    ("HTTPS://www.instagram.com/kepykla", true),
    ("http://www.instagram.com/kepykla", false),
    ("javascript:alert(1)", false),
    ("ordorago://x", false),
    ("https://", false),
    ("not a link", false),
    ("", false),
  ])
  func `only https links are ever opened`(text: String, opens: Bool) {
    #expect((safeLinkURL(text) != nil) == opens)
  }

  @Test func `a review link brings the Google button and the pages, never the stars`() {
    let invitation = Invitation(BranchLinks(
      review: "https://g.page/r/abc/review", instagram: "https://www.instagram.com/kepykla",
      facebook: "javascript:alert(1)", website: "https://kepykla.lt/"))
    #expect(invitation == .review(
      URL(string: "https://g.page/r/abc/review")!,
      social: [
        SocialLink(kind: .instagram, url: URL(string: "https://www.instagram.com/kepykla")!),
        SocialLink(kind: .website, url: URL(string: "https://kepykla.lt/")!),
      ]))
  }

  @Test func `without a review link the screen asks for private stars`() {
    #expect(Invitation(nil) == .stars(social: []))
    #expect(Invitation(BranchLinks(review: "http://g.page/r/abc/review")) == .stars(social: []))
    let pages = Invitation(BranchLinks(tiktok: "https://www.tiktok.com/@kepykla"))
    #expect(pages == .stars(social: [
      SocialLink(kind: .tiktok, url: URL(string: "https://www.tiktok.com/@kepykla")!)
    ]))
  }

  @Test func `every star has a spoken name`() {
    let en = Strings(language: "en")
    #expect(en.plural("customer.thanks.star", 1) == "1 star out of 5")
    #expect(en.plural("customer.thanks.star", 4) == "4 stars out of 5")
    #expect(en("customer.thanks.rated", "Kepykla") == "Thank you! Kepykla will see your rating.")
    let lt = Strings(language: "lt")
    #expect(lt.plural("customer.thanks.star", 4) != en.plural("customer.thanks.star", 4))
  }
}

struct RatingAPITests {
  private func api(_ answer: @escaping (URLRequest) -> StubProtocol.Reply) -> (PublicAPI, String) {
    let host = StubProtocol.host(answer)
    return (PublicAPI(base: URL(string: "https://\(host)")!, session: PublicAPITests.session), host)
  }

  @Test func `a rating is posted to the order and the empty answer is fine`() async throws {
    let (api, host) = api { _ in .init(status: 204, body: "") }
    try await api.rate(token: PublicAPITests.token, rating: 4)
    let sent = try #require(StubProtocol.requests(to: host).first)
    #expect(sent.httpMethod == "POST")
    #expect(sent.url?.path == "/v1/public/orders/\(PublicAPITests.token)/rating")
    #expect(String(decoding: sent.httpBody ?? Data(), as: UTF8.self) == "{\"rating\":4}")
  }

  @Test func `a refused rating is an error, and nothing odd is ever sent`() async throws {
    let (api, host) = api { _ in .init(status: 409, body: "{\"code\":\"not_ratable\"}") }
    await #expect(throws: APIError.conflict("not_ratable")) {
      try await api.rate(token: PublicAPITests.token, rating: 5)
    }
    await #expect(throws: APIError.notFound) { try await api.rate(token: "../x", rating: 5) }
    await #expect(throws: (any Error).self) { try await api.rate(token: PublicAPITests.token, rating: 6) }
    #expect(StubProtocol.requests(to: host).count == 1)
  }
}

@MainActor
struct RatingModelTests {
  let service = FakeService()
  let tokens = MemoryTokens()

  /// A collected order the phone already follows, at a counter with these links.
  func collected(_ links: BranchLinks? = nil) async -> OrderModel {
    service.branchResult = .success(
      Branch(code: "gbd7byn4", name: "Kepykla", logoUrl: nil, pickupText: "Counter",
             defaultLocale: "en", languages: ["en"], links: links))
    service.orderResult = .success(FakeService.view(.collected))
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    var timing = OrderTiming()
    timing.ratingDebounce = .milliseconds(40)
    let model = OrderModel(code: "gbd7byn4", service: service, tokens: tokens, timing: timing)
    await model.start()
    return model
  }

  private var rated: [String] { service.calls.filter { $0.hasPrefix("rate") } }

  @Test func `a star shows at once and only the last one chosen is sent`() async {
    let model = await collected()
    #expect(model.screen == .collected)
    model.rate(2)
    model.rate(4)
    #expect(model.rating == 4)
    #expect(model.ratingState == .saving)
    await eventually { model.ratingState == .saved }
    #expect(model.ratingState == .saved)
    #expect(rated == ["rate 4"])
  }

  @Test func `a refused rating says so and the stars are empty again`() async {
    let model = await collected()
    service.rateResult = .failure(.conflict("not_ratable"))
    model.rate(3)
    await eventually { model.ratingState == .error }
    #expect(model.ratingState == .error)
    #expect(model.rating == nil)
  }

  @Test func `with a Google review link there are no stars to send`() async throws {
    let model = await collected(BranchLinks(review: "https://g.page/r/abc/review"))
    #expect(model.invitation == .review(URL(string: "https://g.page/r/abc/review")!, social: []))
    model.rate(5)
    try await Task.sleep(for: .milliseconds(100))
    #expect(model.rating == nil)
    #expect(rated.isEmpty)
  }

  @Test func `an order that isn't collected can't be rated`() async throws {
    let model = await collected()
    service.orderResult = .success(FakeService.view(.waiting))
    service.streams.last?.yield(.order(FakeService.view(.waiting)))
    await eventually { model.screen != .collected }
    model.rate(5)
    try await Task.sleep(for: .milliseconds(100))
    #expect(rated.isEmpty)
  }

  @Test func `the server's rating is shown when the order is opened again`() async {
    var view = FakeService.view(.collected)
    view.rating = 5
    let model = await collected()
    service.streams.last?.yield(.order(view))
    await eventually { model.rating == 5 }
    #expect(model.rating == 5)
    #expect(model.ratingState == .idle)
  }

  @Test func `a new order starts without a rating`() async {
    let model = await collected()
    model.rate(4)
    await eventually { model.ratingState == .saved }
    model.changeNumber()
    #expect(model.rating == nil)
    #expect(model.ratingState == .idle)
  }
}
