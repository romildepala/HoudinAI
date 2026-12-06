import XCTest

/// Drives the real iOS software keyboard in Mobile Safari against a local
/// Houdin.ai build (behind a logging proxy on :5098), so native autocorrect,
/// auto-capitalise and predictive text actually run.
final class KeyboardUITests: XCTestCase {
    let base = "http://localhost:5098"
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    override func setUp() {
        continueAfterFailure = true
    }

    // MARK: helpers

    func http(_ path: String) -> Data? {
        let sem = DispatchSemaphore(value: 0)
        var out: Data?
        URLSession.shared.dataTask(with: URL(string: base + path)!) { d, _, _ in out = d; sem.signal() }.resume()
        _ = sem.wait(timeout: .now() + 10)
        return out
    }

    func prompts() -> [String] {
        guard let d = http("/__prompts"), let arr = try? JSONSerialization.jsonObject(with: d) as? [String] else { return [] }
        return arr
    }

    func open(look: String = "houdin", show: Bool = false) {
        _ = http("/__reset")
        XCUIDevice.shared.system.open(URL(string: "\(base)/__setup?look=\(look)&show=\(show ? 1 : 0)")!)
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 20))
        let box = composer()
        XCTAssertTrue(box.waitForExistence(timeout: 20), "composer not found")
        sleep(1)
    }

    func composer() -> XCUIElement { safari.webViews.textViews.firstMatch }

    func value() -> String { (composer().value as? String) ?? "" }

    func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    var kb: XCUIElement { safari.keyboards.firstMatch }

    func key(_ label: String) -> XCUIElement {
        let k = kb.keys[label]
        if k.exists { return k }
        return kb.buttons[label]
    }

    /// Tap a character on the on-screen keyboard, switching layers as needed.
    func tapChar(_ ch: Character) {
        let s = String(ch)
        if ch == " " { key("space").tap(); return }
        if ch.isLetter {
            if !key(s.lowercased()).exists && !key(s.uppercased()).exists { key("more").tap() } // back to letters
            if ch.isUppercase {
                if !key(s).exists { key("shift").tap() }
                key(s).tap()
            } else {
                // If auto-capitalise is on, the keyboard shows capitals: a person just
                // taps the key and gets the capital, so do the same.
                if key(s).exists { key(s).tap() } else { key(s.uppercased()).tap() }
            }
            return
        }
        // digits and punctuation live on the numbers layer
        if !key(s).exists { key("more").tap() }
        XCTAssertTrue(key(s).waitForExistence(timeout: 2), "key \(s) not found")
        key(s).tap()
    }

    func typeOnKeyboard(_ text: String) {
        XCTAssertTrue(kb.waitForExistence(timeout: 10), "software keyboard not shown")
        for ch in text { tapChar(ch) }
    }

    func send() {
        for label in ["send", "Send", "return", "Return"] where key(label).exists { key(label).tap(); return }
        XCTFail("no send/return key")
    }

    func startTyping() {
        composer().tap()
        XCTAssertTrue(kb.waitForExistence(timeout: 10), "software keyboard not shown (hardware keyboard connected?)")
    }

    // MARK: tests

    func test1_plainQuestionGetsAutocorrect() {
        open()
        startTyping()
        typeOnKeyboard("teh dog is hapy ")
        shot("1-plain")
        let v = value()
        print("RESULT test1 value=\(v)")
        XCTAssertTrue(v.hasPrefix("The dog is happy"), "expected autocorrect + capital, got: \(v)")
    }

    func test2_trickSecretExactQuestionCorrected() {
        open()
        startTyping()
        typeOnKeyboard(".queen of hearts., what card am i thinkin of ")
        shot("2-trick-typed")
        let v = value()
        print("RESULT test2 value=\(v)")
        XCTAssertFalse(v.lowercased().contains("queen"), "secret visible: \(v)")
        XCTAssertTrue(v.hasPrefix("Master Houdini, r, what card"), "mask wrong: \(v)")
        XCTAssertTrue(v.contains("thinking"), "question not autocorrected: \(v)")
        send()
        sleep(7)
        shot("2-trick-sent")
        let p = prompts().last ?? ""
        print("RESULT test2 server=\(p)")
        XCTAssertTrue(p.hasPrefix(".queen of hearts.,"), "server got: \(p)")
    }

    func test3_showModeFromEmpty() {
        open(show: true)
        startTyping()
        typeOnKeyboard(".queen of hearts., what card am i thinkin of ")
        shot("3-show-typed")
        let v = value()
        print("RESULT test3 value=\(v)")
        XCTAssertFalse(v.lowercased().contains("queen"), "secret visible: \(v)")
        XCTAssertTrue(v.contains("thinking"), "question not autocorrected in Show mode: \(v)")
        send()
        sleep(7)
        let p = prompts().last ?? ""
        print("RESULT test3 server=\(p)")
        XCTAssertTrue(p.hasPrefix(".queen of hearts.,"), "server got: \(p)")
    }

    func test4_backspaceIntoMask() {
        open()
        startTyping()
        typeOnKeyboard(".quen")
        key("delete").tap(); key("delete").tap()
        typeOnKeyboard("een of hearts., which card ")
        let v = value()
        print("RESULT test4 value=\(v)")
        XCTAssertFalse(v.lowercased().contains("quee"), "secret visible: \(v)")
        send()
        sleep(7)
        let p = prompts().last ?? ""
        print("RESULT test4 server=\(p)")
        XCTAssertTrue(p.hasPrefix(".queen of hearts.,"), "server got: \(p)")
    }

    func test5_predictiveBarInQuestion() {
        open()
        startTyping()
        typeOnKeyboard(".ace., what is my favourite fil")
        shot("5-before-prediction")
        // QuickType suggestions sit above the keyboard; tap the middle one if present.
        let suggestions = safari.keyboards.firstMatch.otherElements.matching(identifier: "Predictive").firstMatch
        var tapped = false
        if suggestions.exists {
            let cells = suggestions.buttons
            if cells.count >= 2 { cells.element(boundBy: 1).tap(); tapped = true }
        }
        shot("5-after-prediction")
        let v = value()
        print("RESULT test5 value=\(v) tappedSuggestion=\(tapped)")
        XCTAssertFalse(v.lowercased().contains("ace."), "secret visible: \(v)")
        send()
        sleep(7)
        let p = prompts().last ?? ""
        print("RESULT test5 server=\(p)")
        XCTAssertTrue(p.hasPrefix(".ace.,"), "server got: \(p)")
    }

    func test6_miracalLook() {
        open(look: "miracal")
        startTyping()
        typeOnKeyboard(".queen of hearts., what card am i thinkin of ")
        shot("6-miracal")
        let v = value()
        print("RESULT test6 value=\(v)")
        XCTAssertFalse(v.lowercased().contains("queen"), "secret visible: \(v)")
        XCTAssertTrue(v.contains("thinking"), "question not autocorrected: \(v)")
        send()
        sleep(7)
        let p = prompts().last ?? ""
        print("RESULT test6 server=\(p)")
        XCTAssertTrue(p.hasPrefix(".queen of hearts.,"), "server got: \(p)")
    }

    func test7_capitalsAndNumbersInSecret() {
        open()
        startTyping()
        typeOnKeyboard(".Room 101., where am i ")
        let v = value()
        print("RESULT test7 value=\(v)")
        XCTAssertFalse(v.contains("Room") || v.contains("101"), "secret visible: \(v)")
        send()
        sleep(7)
        let p = prompts().last ?? ""
        print("RESULT test7 server=\(p)")
        XCTAssertTrue(p.hasPrefix(".Room 101.,"), "server got: \(p)")
    }

    func test8_sendTwice() {
        open()
        startTyping()
        typeOnKeyboard(".ace., which card ")
        send()
        sleep(7)
        let afterFirst = value()
        print("RESULT test8 afterFirst=\(afterFirst)")
        XCTAssertTrue(afterFirst.isEmpty || afterFirst.hasPrefix("Ask "), "composer not cleared: \(afterFirst)")
        composer().tap()
        typeOnKeyboard(".seven., what number ")
        send()
        sleep(7)
        shot("8-second")
        let ps = prompts()
        print("RESULT test8 server=\(ps)")
        XCTAssertEqual(ps.count, 2)
        XCTAssertTrue(ps.last?.hasPrefix(".seven.,") ?? false, "server got: \(ps)")
    }

    /// The answer must not appear sooner than 4 s after send (and not much later than 6 s with an instant server).
    func test9_readingPause() {
        open()
        startTyping()
        typeOnKeyboard(".ace., which card ")
        let t0 = Date()
        send()
        let reading = safari.staticTexts["Reading your mind…"]
        XCTAssertTrue(reading.waitForExistence(timeout: 2), "no Reading your mind… indicator")
        let answer = safari.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "It's ace")).firstMatch
        XCTAssertTrue(answer.waitForExistence(timeout: 12), "no answer")
        let secs = Date().timeIntervalSince(t0)
        print("RESULT test9 seconds=\(secs)")
        XCTAssertGreaterThanOrEqual(secs, 3.9)
        XCTAssertLessThanOrEqual(secs, 7.5) // includes UI-test polling overhead
    }

    /// Secrets of 3, 8, 15 and 28 characters: one masked character per keystroke, and they arrive exact.
    func test10_secretLengthsMaskPerKeystroke() {
        for secret in ["ace", "seven of", "queen of hearts", "the eiffel tower at midnight"] {
            open()
            startTyping()
            typeOnKeyboard(".\(secret)., which card ")
            let v = value()
            print("RESULT test10 len=\(secret.count) value=\(v)")
            let phrase = Array("Master Houdini, read my mind...")
            let n = secret.count + 2
            let masked = String((0..<n).map { $0 < phrase.count ? phrase[$0] : "." })
            XCTAssertTrue(v.hasPrefix(masked + ", which card"), "mask wrong for \(secret): \(v)")
            send()
            sleep(7)
            let p = prompts().last ?? ""
            print("RESULT test10 len=\(secret.count) server=\(p)")
            XCTAssertTrue(p.hasPrefix(".\(secret).,"), "server got: \(p)")
        }
    }
}
