import XCTest

/// Two-device run: one simulator is the show phone, another runs /control.
/// Start `testControlPhoneAnswers` first (it waits), then `testShowPhoneAsks`.
/// Env: TEST_RUNNER_BASE_URL, TEST_RUNNER_SHOW_URL, TEST_RUNNER_PERFORMER, TEST_RUNNER_PIN.
final class RemoteAnswerUITests: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    var env: [String: String] { ProcessInfo.processInfo.environment }

    func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    var kb: XCUIElement { safari.keyboards.firstMatch }

    func key(_ label: String) -> XCUIElement {
        let k = kb.keys[label]
        return k.exists ? k : kb.buttons[label]
    }

    /// Tap characters on the real on-screen keyboard, like a finger.
    func tapKeys(_ text: String) {
        XCTAssertTrue(kb.waitForExistence(timeout: 10))
        for ch in text {
            let s = String(ch)
            if ch == " " { key("space").tap(); continue }
            if ch.isLetter {
                if !key(s.lowercased()).exists && !key(s.uppercased()).exists { key("more").tap() }
                if ch.isUppercase && !key(s).exists { key("shift").tap() }
                if key(s).exists { key(s).tap() } else { key(s.uppercased()).tap() }
                continue
            }
            if !key(s).exists { key("more").tap() }
            key(s).tap()
        }
    }

    func tapSendKey() -> Bool {
        for label in ["send", "Send", "return", "Return"] where key(label).exists { key(label).tap(); return true }
        return false
    }

    func open(_ url: String) {
        XCUIDevice.shared.system.open(URL(string: url)!)
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 20))
    }

    func testControlPhoneAnswers() {
        let base = env["BASE_URL"] ?? "http://localhost:5096"
        open("\(base)/control")
        let username = safari.webViews.textFields["Username"]
        XCTAssertTrue(username.waitForExistence(timeout: 20))
        username.tap()
        username.typeText(env["PERFORMER"] ?? "showtest")
        // The keyboard toolbar covers the PIN field: close the keyboard first.
        for label in ["Done", "done"] where safari.toolbars.buttons[label].exists { safari.toolbars.buttons[label].tap(); break }
        if safari.keyboards.firstMatch.exists { safari.webViews.staticTexts["Control room"].firstMatch.tap() }
        sleep(1)
        let pin = safari.webViews.secureTextFields.firstMatch
        pin.tap()
        sleep(1)
        tapKeys(env["PIN"] ?? "4821")
        let logIns = safari.webViews.buttons.matching(NSPredicate(format: "label == %@", "Log in"))
        logIns.element(boundBy: logIns.count - 1).tap() // the submit button (the first is the tab)
        XCTAssertTrue(safari.webViews.staticTexts["Waiting for a question…"].waitForExistence(timeout: 20), "not logged in")
        shot("control-waiting")

        // Wait for the show phone's question.
        let asked = safari.webViews.staticTexts["They asked"]
        XCTAssertTrue(asked.waitForExistence(timeout: 120), "no question arrived")
        sleep(2) // let the audience see the countdown on video
        shot("control-question")
        let answer = safari.webViews.textFields["Answer"]
        answer.tap()
        sleep(1)
        tapKeys("Queen of Hearts")
        safari.webViews.buttons["Send answer"].tap()
        XCTAssertTrue(safari.webViews.staticTexts["Sent. Houdini is revealing it…"].waitForExistence(timeout: 10) ||
                      safari.webViews.staticTexts["Waiting for a question…"].waitForExistence(timeout: 5))
        shot("control-sent")
        sleep(10)
    }

    func testShowPhoneAsks() {
        guard let showURL = env["SHOW_URL"] else { return XCTFail("SHOW_URL not set") }
        open(showURL)
        let box = safari.webViews.textViews.firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 20))
        sleep(2)
        box.tap()
        tapKeys("what card am i thinking of")
        sleep(1)
        XCTAssertTrue(tapSendKey(), "no send key on the keyboard")
        XCTAssertTrue(safari.webViews.staticTexts["Reading your mind…"].waitForExistence(timeout: 5), "no Reading your mind…")
        shot("show-reading")
        let reveal = safari.webViews.staticTexts["It's Queen of Hearts."]
        XCTAssertTrue(reveal.waitForExistence(timeout: 90), "answer not revealed")
        sleep(2)
        shot("show-reveal")
    }
}
