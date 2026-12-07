import SwiftUI
import UIKit

/// Custom UITextView that blocks paste, cut, and drop actions at the UIKit level.
struct NoPasteTextView: UIViewRepresentable {
    @Binding var text: String
    var onPasteBlocked: () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    func makeUIView(context: Context) -> RestrictedTextView {
        let tv = RestrictedTextView()
        tv.delegate = context.coordinator
        tv.onPasteBlocked = onPasteBlocked
        tv.backgroundColor = UIColor(red: 0.05, green: 0.08, blue: 0.14, alpha: 1.0)
        tv.textColor = .white
        tv.font = UIFont.systemFont(ofSize: 15, weight: .regular)
        tv.layer.cornerRadius = 12
        tv.layer.borderWidth = 1
        tv.layer.borderColor = UIColor(red: 0.25, green: 0.32, blue: 0.44, alpha: 1.0).cgColor
        tv.textContainerInset = UIEdgeInsets(top: 12, left: 10, bottom: 12, right: 10)
        tv.autocorrectionType = .no
        tv.spellCheckingType = .no
        tv.smartQuotesType = .no
        tv.smartDashesType = .no
        tv.autocapitalizationType = .sentences
        return tv
    }

    func updateUIView(_ uiView: RestrictedTextView, context: Context) {
        if uiView.text != text {
            uiView.text = text
        }
    }

    final class Coordinator: NSObject, UITextViewDelegate {
        var parent: NoPasteTextView
        init(_ parent: NoPasteTextView) { self.parent = parent }
        func textViewDidChange(_ textView: UITextView) {
            parent.text = textView.text
        }
    }

    final class RestrictedTextView: UITextView {
        var onPasteBlocked: (() -> Void)?

        override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
            if action == #selector(UIResponderStandardEditActions.paste(_:)) ||
               action == #selector(UIResponderStandardEditActions.pasteAndMatchStyle(_:)) ||
               action == #selector(UIResponderStandardEditActions.pasteAndGo(_:)) {
                return false
            }
            return super.canPerformAction(action, withSender: sender)
        }

        override func paste(_ sender: Any?) {
            onPasteBlocked?()
        }
    }
}

struct WillpowerLockView: View {
    @ObservedObject var shield: ShieldManager
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase

    private enum Phase {
        case idle
        case waiting
        case typing
    }

    private let sentences = [
        "Zamanimi algoritmalara degil kendi sectigim hedeflere harcamayi seciyorum",
        "Kisa videolarin sahte dopamini yerine gercek hayatima odaklanmayi seciyorum",
        "Dikkatim benim en degerli hazinemdir ve kontrolu tamamen kendi elimde tutuyorum",
        "Sonsuz kaydirma tuzagina dusmeden sadece ihtiyacim olana bakip cikacagim",
        "Telefon ekraninda kaybolmak yerine bugun kendim icin faydali bir adim atiyorum",
        "Algoritmanin benim yerime ne izleyecegime karar vermesine izin vermiyorum",
    ]

    @State private var phase: Phase = .idle
    @State private var waitLeft: Int = 60
    @State private var resetMessage: String = ""
    @State private var targetPhrase: String = ""
    @State private var typedText: String = ""
    @State private var pasteWarning: String = ""

    private let waitTimer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    private var formattedRemaining: String {
        let m = shield.remainingSeconds / 60
        let s = shield.remainingSeconds % 60
        return String(format: "%02d:%02d", m, s)
    }

    private var phraseMatches: Bool {
        !targetPhrase.isEmpty && typedText.trimmingCharacters(in: .whitespacesAndNewlines) == targetPhrase
    }

    var body: some View {
        NavigationStack {
            ZStack {
                Color(red: 0.04, green: 0.07, blue: 0.13).ignoresSafeArea()

                ScrollView {
                    VStack(spacing: 18) {
                        headerCard
                        mainCard
                    }
                    .padding(18)
                }
            }
            .navigationTitle("Kalkan Ayarları")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Kapat") { dismiss() }
                        .foregroundStyle(.white)
                }
            }
            .preferredColorScheme(.dark)
        }
        .onReceive(waitTimer) { _ in
            guard phase == .waiting else { return }
            if waitLeft > 1 {
                waitLeft -= 1
            } else {
                waitLeft = 0
                targetPhrase = generatePhrase()
                typedText = ""
                pasteWarning = ""
                phase = .typing
            }
        }
        .onChange(of: scenePhase) { newPhase in
            if newPhase != .active && phase == .waiting {
                waitLeft = 60
                resetMessage = "Uygulamadan ayrıldığın için 60 saniye sayacı baştan başladı."
            }
        }
    }

    private var headerCard: some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Text("OdakKalkan · Tam Ekran")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                Text(shield.isBreakActive ? "15 Dakikalık Mola Açık" : "Kalkan Aktif")
                    .font(.title3.bold())
                    .foregroundStyle(.white)
            }
            Spacer()
            Circle()
                .fill(shield.isBreakActive ? Color.orange : Color.green)
                .frame(width: 12, height: 12)
        }
        .padding(16)
        .background(Color(red: 0.08, green: 0.12, blue: 0.20), in: RoundedRectangle(cornerRadius: 16))
    }

    @ViewBuilder
    private var mainCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            if shield.isBreakActive {
                Text("Kalan Mola Süresi")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Text(formattedRemaining)
                    .font(.system(size: 44, weight: .heavy, design: .rounded).monospacedDigit())
                    .foregroundStyle(.orange)
                Text("Süre dolduğu an tüm sekmeler otomatik olarak tekrar kilitlenecek.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Button {
                    shield.lockImmediately()
                    phase = .idle
                } label: {
                    Text("Molayı Hemen Bitir ve Kilitle")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 14)
                }
                .buttonStyle(.borderedProminent)
                .tint(.green)
            } else if phase == .idle {
                Text("Aktif Koruma Kuralları")
                    .font(.headline)
                VStack(alignment: .leading, spacing: 8) {
                    Text("• Instagram: Son 24 saat Takip Edilenler, Hikayeler ve DM açık. DM tekil Reels kaydırmaya kilitli.")
                    Text("• TikTok: Son 24 saat Takip Edilenler, DM, Arama, Beğenilenler/Taslaklar/Kaydedilenler açık.")
                    Text("• YouTube: Abonelikler ve Arama açık. Shorts, Öneriler ve Yorumlar kapalı.")
                }
                .font(.footnote)
                .foregroundStyle(.secondary)

                Button {
                    waitLeft = 60
                    resetMessage = ""
                    phase = .waiting
                } label: {
                    Text("15 Dakikalık Mola İste (60 sn + Cümle Kilidi)")
                        .font(.subheadline.weight(.bold))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 14)
                }
                .buttonStyle(.bordered)
                .tint(.white)
            } else if phase == .waiting {
                VStack(spacing: 12) {
                    Text("1. Adım: Kesintisiz Bekleme")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                    Text("\(waitLeft) sn")
                        .font(.system(size: 52, weight: .heavy, design: .rounded).monospacedDigit())
                        .foregroundStyle(.cyan)
                    Text("Bu ekrandan çıkarsan veya telefonu kilitlersen sayaç 60 saniyeye sıfırlanır.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                    if !resetMessage.isEmpty {
                        Text(resetMessage)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.red)
                            .multilineTextAlignment(.center)
                    }
                    Button {
                        phase = .idle
                    } label: {
                        Text("Vazgeç ve Kalkanı Koru")
                            .font(.headline)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 13)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(.green)
                }
                .frame(maxWidth: .infinity)
            } else {
                Text("2. Adım: Aşağıdaki cümleyi kopyalamadan birebir yaz")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Text(targetPhrase)
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(.white)
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color(red: 0.05, green: 0.08, blue: 0.14), in: RoundedRectangle(cornerRadius: 12))

                NoPasteTextView(text: $typedText) {
                    pasteWarning = "Kopyala-yapıştır engellendi. Harf harf kendin yaz."
                }
                .frame(height: 92)

                if !pasteWarning.isEmpty {
                    Text(pasteWarning)
                        .font(.caption)
                        .foregroundStyle(.red)
                }

                HStack(spacing: 10) {
                    Button("Vazgeç") {
                        phase = .idle
                    }
                    .buttonStyle(.bordered)
                    .frame(maxWidth: .infinity)

                    Button("15 dk Mola Başlat") {
                        shield.startFifteenMinuteBreak()
                        phase = .idle
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(.orange)
                    .disabled(!phraseMatches)
                    .frame(maxWidth: .infinity)
                }
            }
        }
        .padding(18)
        .background(Color(red: 0.08, green: 0.12, blue: 0.20), in: RoundedRectangle(cornerRadius: 16))
    }

    private func generatePhrase() -> String {
        let base = sentences.randomElement() ?? sentences[0]
        let code = Int.random(in: 1000...9999)
        return "\(base) \(code)"
    }
}
