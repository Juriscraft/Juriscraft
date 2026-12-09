<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:sm="http://www.sitemaps.org/schemas/sitemap/0.9">
<xsl:output method="html" encoding="UTF-8" indent="yes"/>
<xsl:template match="/">
<html>
<head>
<title>JurisCraft AI — Sitemap</title>
<meta charset="UTF-8"/>
<meta name="robots" content="noindex"/>
<style>
  body{font-family:Inter,system-ui,sans-serif;background:#F7F6F2;color:#1B1E22;margin:0;padding:40px}
  h1{font-size:20px}
  table{width:100%;border-collapse:collapse;margin-top:16px;background:#fff;border:1px solid #E7E4DC;border-radius:8px;overflow:hidden}
  th,td{text-align:left;padding:10px 14px;border-bottom:1px solid #E7E4DC;font-size:14px}
  th{background:#EFF3EE;color:#3A3F46}
  a{color:#4C8C72;text-decoration:none}
  a:hover{text-decoration:underline}
</style>
</head>
<body>
<h1>JurisCraft AI — XML Sitemap</h1>
<table>
<tr><th>URL</th><th>Last modified</th><th>Change frequency</th><th>Priority</th></tr>
<xsl:for-each select="sm:urlset/sm:url">
<tr>
<td><a href="{sm:loc}"><xsl:value-of select="sm:loc"/></a></td>
<td><xsl:value-of select="sm:lastmod"/></td>
<td><xsl:value-of select="sm:changefreq"/></td>
<td><xsl:value-of select="sm:priority"/></td>
</tr>
</xsl:for-each>
</table>
</body>
</html>
</xsl:template>
</xsl:stylesheet>
