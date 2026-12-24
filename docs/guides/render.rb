# frozen_string_literal: true

require 'cgi'
require 'pathname'
require 'rdoc'
require 'rdoc/markdown'

abort "Usage: ruby docs/guides/render.rb [--check]" unless [[], ['--check']].include?(ARGV)

docs = Pathname.new(File.expand_path('..', __dir__))
pages = %w[
  README project-status project-history
  guides/user guides/owner guides/developer guides/cloudflare-staging guides/ci-cd guides/dependency-security
].to_h { |name| ["#{name}.md", "#{name}.html"] }
navigation = {
  'README' => '文件中心', 'project-status' => '專案現況', 'project-history' => '專案沿革',
  'guides/user' => '家人使用', 'guides/owner' => '家族管理', 'guides/developer' => '開發與部署',
  'guides/cloudflare-staging' => 'Cloudflare 維運', 'guides/ci-cd' => 'CI/CD',
  'guides/dependency-security' => '套件安全'
}

def render_markdown(source, options)
  RDoc::Markdown.new.parse(source).accept(RDoc::Markup::ToHtml.new(options))
end

def render_tables(source, options)
  # RDoc 6.1 does not render pipe tables. Keep code fences verbatim and convert
  # the simple tables used in the guides with the same inline Markdown parser.
  source.split(/(^```[^\n]*\n.*?^```[ \t]*$\n?)/m).map.with_index do |block, index|
    next block if index.odd?

    block.gsub(/(?:^\|[^\n]*\|[ \t]*\n){3,}/) do |table|
      rows = table.lines.map { |row| row.strip[1...-1].split(/(?<!\\)\|/, -1).map(&:strip) }
      header, separator, *items = rows
      next table unless separator.all? { |cell| cell.match?(/\A:?-{3,}:?\z/) }

      abort 'Mismatched documentation table columns' unless rows.all? { |row| row.length == header.length }
      render_row = lambda do |row, element|
        scope = element == 'th' ? ' scope="col"' : ''
        cells = row.map do |cell|
          inline = render_markdown(cell.gsub('\\|', '|'), options).strip.sub(/\A<p>/, '').sub(/<\/p>\z/, '')
          "<#{element}#{scope}>#{inline}</#{element}>"
        end.join
        "<tr>#{cells}</tr>"
      end
      "<table>\n<thead>#{render_row.call(header, 'th')}</thead>\n<tbody>\n" \
        "#{items.map { |row| render_row.call(row, 'td') }.join("\n")}\n</tbody>\n</table>\n"
    end
  end.join
end

pages.each do |markdown, html|
  directory = docs.join(markdown).dirname
  source = docs.join(markdown).read(encoding: 'UTF-8').sub(/\A---\r?\n.*?\r?\n---\r?\n\s*/m, '')
  title = source.lines.first.delete_prefix('# ').strip
  options = RDoc::Options.new
  options.output_decoration = true
  body = render_markdown(render_tables(source, options), options)
  # RDoc 6.1 會丟失圖片說明。用原稿的替代文字做可展開圖例，不讓長截圖擠走下一步。
  captions = source.scan(%r{^!\[([^\]\n]+)\]\((images/[\w-]+\.png)\)$}).to_h.invert
  body = body.gsub(%r{<p><img src="(images/[\w-]+\.png)"></p>}) do
    path = Regexp.last_match(1)
    abort "Missing guide image: #{path}" unless directory.join(path).file?
    caption = CGI.escapeHTML(captions.fetch(path))
    %(<details class="example"><summary>看圖：#{caption}</summary><img src="#{path}" alt="#{caption}" loading="lazy"></details>)
  end
  sections = body.scan(/<h2 id="([^"]+)">([^<]+)<span>/).map do |id, name|
    %(<li><a href="##{id}">#{name}</a></li>)
  end
  unless sections.empty?
    body = body.sub('</h1>') do
      %(</h1><details class="toc"><summary>本頁目錄</summary><ul>#{sections.join}</ul></details>)
    end
  end
  body = body.gsub(/href="([A-Za-z0-9_.\/-]+\.md)"/) do |href|
    key = directory.join(Regexp.last_match(1)).relative_path_from(docs).to_s
    target = pages[key]
    target ? %(href="#{docs.join(target).relative_path_from(directory)}") : href
  end
  nav = navigation.map do |name, label|
    target = "#{name}.html"
    current = target == html ? ' aria-current="page"' : ''
    %(<a href="#{docs.join(target).relative_path_from(directory)}"#{current}>#{label}</a>)
  end.join(' · ')
  rendered = <<~HTML
    <!doctype html>
    <html lang="zh-Hant">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>#{CGI.escapeHTML(title)}</title>
      <style>
        :root { color-scheme: light dark; font-family: system-ui, "PingFang TC", sans-serif; }
        body { max-width: 48rem; margin: auto; padding: 1rem 1.1rem 4rem; line-height: 1.75; overflow-wrap: anywhere; }
        h1, h2 { line-height: 1.35; text-wrap: balance; }
        h1 { font-size: clamp(1.45rem, 5vw, 2rem); }
        h2 { font-size: 1.3rem; margin-top: 2rem; border-top: 1px solid GrayText; padding-top: 1rem; }
        h1 span, h2 span a:first-child { display: none; }
        h2 span { font-size: 1rem; margin-left: .5rem; }
        a { color: light-dark(#155b91, #9bd5ff); text-underline-offset: .2em; }
        nav a { display: inline-block; padding-block: .42rem; }
        summary { padding: .6rem .8rem; cursor: pointer; font-weight: 600; }
        details { background: light-dark(#eef5fa, #192d3d); border-radius: .6rem; margin: .6rem 0; }
        .toc ul { padding: 0 1rem 1rem 2rem; }
        .toc a { display: block; padding-block: .35rem; }
        .example img { display: block; width: min(100%, 390px); height: auto; margin: auto; }
        [aria-current=page] { font-weight: 700; }
        table { border-collapse: collapse; width: 100%; }
        th, td { padding: .45rem; border-bottom: 1px solid GrayText; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
        pre { overflow-x: auto; padding: 1rem; border: 1px solid GrayText; border-radius: .5rem; }
        code, tt { overflow-wrap: anywhere; }
        li + li { margin-top: .35rem; }
        @media print { nav { display: none; } pre { white-space: pre-wrap; } h2 { break-after: avoid; } }
      </style>
    </head>
    <body>
      <nav aria-label="手冊切換"><details><summary>切換手冊</summary>#{nav}</details></nav>
      <main id="top">
    #{body.strip}
      </main>
    </body>
    </html>
  HTML
  target = docs.join(html)
  if ARGV.include?('--check')
    abort "Out of date: #{target}" unless File.file?(target) && File.read(target, encoding: 'UTF-8') == rendered
  else
    File.write(target, rendered, encoding: 'UTF-8')
  end
end
