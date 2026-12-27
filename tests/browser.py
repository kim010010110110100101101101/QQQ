"""Optional Playwright checks. Run with a local Chrome installation, community Chromium, or a URL."""
import pathlib
import sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
URL = sys.argv[1] if len(sys.argv) > 1 else (ROOT / "QQQ定投策略对比_展示页.html").as_uri()


def exercise(page, width):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('response', lambda r: errors.append(str(r.status)+' '+r.url) if r.status >= 400 else None)
    page.set_default_timeout(8000)
    page.goto(URL, timeout=35000)
    page.wait_for_selector('#plot svg')
    assert page.locator('#summary tbody tr').count() == 8
    assert page.locator('#strategy option').count() == 8
    assert '同本金差额' in page.inner_text('#summary')
    assert page.locator('#legend [aria-pressed=true]').count() == 1
    assert page.get_attribute('#row-high', 'aria-pressed') == 'true'
    assert page.locator('#plot circle:not(#dot-cost)').count() == 1
    assert page.locator('#dot-high').count() == 1
    assert page.inner_text('#toggle') == '全部显示'
    assert '120 个月' in page.inner_text('#context')
    assert page.evaluate('document.documentElement.scrollWidth') <= width
    print(width, page.inner_text('#updated'), page.inner_text('#val-high').replace('\n',' '))
    page.click('#pair')
    if URL.startswith('http'):
        page.reload(timeout=30000)
        page.wait_for_selector('#plot svg')
    assert page.locator('#legend [aria-pressed=true]').count() == 2
    assert page.locator('#dot-extra, #dot-even').count() == 2
    page.click('#toggle')
    if URL.startswith('http'):
        page.reload(timeout=30000)
        page.wait_for_selector('#plot svg')
    assert page.locator('#legend [aria-pressed=true]').count() == 8
    page.click('#row-high')
    assert page.locator('#legend [aria-pressed=true]').count() == 7
    page.click('#toggle')
    page.click('[data-metric=roi]')
    assert not page.is_visible('#principal')
    page.focus('#plot')
    page.keyboard.press('ArrowLeft')
    assert page.inner_text('#legend-title') != '期末表现'
    page.keyboard.press('Escape')
    assert page.inner_text('#legend-title') == '期末表现'
    page.click('[data-sort=rate]')
    assert page.locator('[aria-sort=descending]').count() == 1
    with page.expect_download() as dl:
        page.click('#export')
    csv = dl.value.path().read_text(encoding='utf-8-sig')
    assert len(csv.splitlines()) == 9 and '年化 XIRR' in csv
    assert '同本金差额' in csv and '价值平均' in csv and '均线偏离' in csv
    page.click('[data-log=extra]')
    page.wait_for_selector('#orders #trades tbody')
    assert page.input_value('#strategy') == 'extra'
    page.select_option('#event', '加仓')
    assert '次日开盘' in page.inner_text('#trades')
    with page.expect_download() as dl:
        page.click('#download-trades')
    assert '次日开盘' in dl.value.path().read_text(encoding='utf-8-sig')
    page.select_option('#strategy','pause')
    page.select_option('#event','暂停')
    assert '本月跳过' in page.inner_text('#trades')
    for strategy, reason in [('ma', '日均线'), ('change', '上月价格'), ('value', '上月末'), ('growth', '每满 12 个月')]:
        page.select_option('#strategy',strategy)
        assert reason in page.inner_text('#trades')
    page.click('nav a[href="#method"]')
    page.wait_for_selector('#method h2')
    assert '同本金平摊' in page.inner_text('#rules')
    page.click('nav a[href="#compare"]')
    page.click('[data-months="60"]')
    assert '60 个月' in page.inner_text('#context')
    page.click('#config')
    page.fill('[name=amount]','1500')
    page.fill('[name=start]','2020-01')
    page.fill('[name=end]','2022-06')
    page.fill('[name=step]','8')
    page.fill('[name=maDays]','100')
    page.fill('[name=tilt]','25')
    page.fill('[name=targetGrowth]','0')
    page.fill('[name=raise]','0')
    page.select_option('[name=dividend]','no')
    assert '−24%' in page.inner_text('#tiers')
    page.click('[type=submit]')
    assert '30 个月' in page.inner_text('#context') and '$45,000' in page.inner_text('#summary')
    if URL.startswith('http'):
        page.reload(timeout=30000)
        page.wait_for_selector('#plot svg')
        assert '30 个月' in page.inner_text('#context')
    assert '100 日均线' in page.inner_text('#row-ma')
    assert '25%' in page.inner_text('#row-change')
    assert '0%' in page.inner_text('#row-value')
    assert page.inner_text('#val-growth') == page.inner_text('#val-high')
    page.click('#config')
    page.click('#reset')
    page.click('[type=submit]')
    page.click('[data-months="0"]')
    assert '1999-03-10' in page.inner_text('#context')
    page.click('[data-metric=value]')
    assert page.evaluate('document.documentElement.scrollWidth') <= width
    assert not errors, errors
    print('OK',width)


with sync_playwright() as p:
    try:
        browser = p.chromium.launch(channel='chrome')
    except Exception:
        browser = p.chromium.launch()
    for w in [1420, 390]:
        tab = browser.new_page(viewport={'width':w,'height':900}, is_mobile=w<760, has_touch=w<760)
        exercise(tab,w)
        tab.close()
    browser.close()
