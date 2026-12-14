import Foundation
import OrdoragoKit

/// "Your orders" on the home screen: the orders this phone followed in the last 24 hours,
/// each with its status as the server gives it now (rule 10: no status is guessed).
@MainActor
@Observable
final class RecentOrders {
  enum Status: Equatable {
    case waiting, ready, onTheWay, collected, cancelled, expired

    init?(_ view: OrderView) {
      switch view.status {
      case .waiting: self = .waiting
      case .ready: self = view.acknowledged ? .onTheWay : .ready
      case .collected: self = .collected
      case .cancelled: self = .cancelled
      case .expired: self = .expired
      case .unknown: return nil
      }
    }

    var key: String {
      switch self {
      case .waiting: "waiting"
      case .ready: "ready"
      case .onTheWay: "onTheWay"
      case .collected: "collected"
      case .cancelled: "cancelled"
      case .expired: "expired"
      }
    }
  }

  struct Row: Identifiable, Equatable {
    let code: String
    let number: String
    let branch: String
    /// Nil when the server couldn't be reached: the row shows no status rather than an old one.
    let status: Status?
    var id: String { code }
  }

  private(set) var rows: [Row] = []
  @ObservationIgnored private let store: SavedOrders?
  @ObservationIgnored private let service: (any OrderService)?

  init(store: SavedOrders = SavedOrders(), service: any OrderService = PublicAPI.configured) {
    self.store = store
    self.service = service
  }

  /// Fixed rows, for the demo screens.
  init(rows: [Row]) {
    self.rows = rows
    store = nil
    service = nil
  }

  func refresh() async {
    guard let store, let service else { return }
    var fresh: [Row] = []
    for saved in store.recent() {
      do {
        let view = try await service.order(token: saved.token)
        fresh.append(Row(code: saved.code, number: view.number, branch: view.branch.name,
                         status: Status(view)))
      } catch APIError.notFound {
        store.forget(code: saved.code)  // the order is gone from the server: gone here too
      } catch {
        // Offline: the order stays, without a status, and opening it reconnects
        if let old = rows.first(where: { $0.code == saved.code }) {
          fresh.append(Row(code: old.code, number: old.number, branch: old.branch, status: nil))
        }
      }
    }
    rows = fresh
  }
}
