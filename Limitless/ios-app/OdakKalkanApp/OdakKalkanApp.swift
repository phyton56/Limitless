import SwiftUI

@main
struct OdakKalkanApp: App {
    @StateObject private var shield = ShieldManager()

    var body: some Scene {
        WindowGroup {
            MainShellView(shield: shield)
                .preferredColorScheme(.dark)
                .onOpenURL { url in
                    shield.handleDeepLink(url)
                }
        }
    }
}

struct MainShellView: View {
    @ObservedObject var shield: ShieldManager

    var body: some View {
        VStack(spacing: 0) {
            // Keep all 3 WebViews alive simultaneously so switching tabs is instant
            ZStack {
                ForEach(SocialTab.allCases) { tab in
                    FilteredWebView(tab: tab, shield: shield)
                        .opacity(shield.selectedTab == tab ? 1 : 0)
                        .allowsHitTesting(shield.selectedTab == tab)
                }
            }
            .background(Color.black)

            // Clean native dark bottom bar (ZERO Safari chrome, ZERO tempting Break button)
            HStack(spacing: 0) {
                ForEach(SocialTab.allCases) { tab in
                    let isSelected = shield.selectedTab == tab
                    Button {
                        shield.selectedTab = tab
                    } label: {
                        VStack(spacing: 4) {
                            Image(systemName: tab.systemImage)
                                .font(.system(size: 19, weight: isSelected ? .bold : .regular))
                            Text(tab.title)
                                .font(.system(size: 11, weight: isSelected ? .semibold : .regular))
                        }
                        .foregroundStyle(isSelected ? Color.white : Color.gray)
                        .frame(maxWidth: .infinity)
                        .padding(.top, 10)
                        .padding(.bottom, 6)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .background(
                Color(red: 0.06, green: 0.06, blue: 0.07)
                    .ignoresSafeArea(edges: .bottom)
            )
            .overlay(alignment: .top) {
                Divider().background(Color.white.opacity(0.12))
            }
        }
        .background(Color.black.ignoresSafeArea())
        .sheet(isPresented: $shield.showSettingsSheet) {
            WillpowerLockView(shield: shield)
        }
    }
}
