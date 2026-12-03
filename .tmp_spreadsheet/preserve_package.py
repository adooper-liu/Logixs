"""Preserve native XLSX features unsupported by the artifact-tool roundtrip.

All authored values come from the verified artifact-tool candidates. Only changed
cell payloads and explicitly changed layout areas are transferred to originals.
Unchanged ZIP parts and original style definitions are retained byte for byte.
"""
import copy
import glob
import hashlib
import json
import pathlib
import re
import zipfile
import xml.etree.ElementTree as ET
import openpyxl

BASE=pathlib.Path('D:/Logixs')
TMP=BASE/'.tmp_spreadsheet'
NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
ET.register_namespace('',NS)
ET.register_namespace('r',REL)
q=lambda s:f'{{{NS}}}{s}'
def colnum(ref):
    n=0
    for c in re.match('[A-Z]+',ref)[0]:n=n*26+ord(c)-64
    return n
def setpayload(cell, value, cached=None):
    for child in list(cell):
        if child.tag in [q('f'),q('v'),q('is')]:cell.remove(child)
    cell.attrib.pop('t',None)
    if value is None:return
    if isinstance(value,str) and value.startswith('='):
        ET.SubElement(cell,q('f')).text=value[1:]
        if cached is not None:ET.SubElement(cell,q('v')).text=str(cached)
    elif isinstance(value,str):
        cell.set('t','inlineStr')
        t=ET.SubElement(ET.SubElement(cell,q('is')),q('t'))
        t.set('{http://www.w3.org/XML/1998/namespace}space','preserve');t.text=value
    elif isinstance(value,bool):
        cell.set('t','b');ET.SubElement(cell,q('v')).text='1' if value else '0'
    else:ET.SubElement(cell,q('v')).text=str(value)

report=[]
for record in json.loads((TMP/'inputs.json').read_text(encoding='utf8')):
    name=record['file']; original=BASE/'docs'/name
    assert hashlib.sha256(original.read_bytes()).hexdigest()==record['sha256'],'Original changed externally'
    candidate=TMP/'candidates'/name
    before=openpyxl.load_workbook(original,data_only=False)
    after=openpyxl.load_workbook(candidate,data_only=False)
    cache=openpyxl.load_workbook(candidate,data_only=True)
    changed_parts={}; cell_changes=[]
    with zipfile.ZipFile(original) as z, zipfile.ZipFile(candidate) as cz:
        # Both workbooks retain original sheet order. Derive the original part paths.
        wb=ET.fromstring(z.read('xl/workbook.xml'))
        relationships=ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
        targets={e.attrib['Id']:e.attrib['Target'] for e in relationships}
        sheetpaths={}
        for s in wb.find(q('sheets')):
            target=targets[s.attrib[f'{{{REL}}}id']]
            sheetpaths[s.attrib['name']]=target.lstrip('/') if target.startswith('/') else 'xl/'+target
        for s,a in zip(before,after):
            assert s.title==a.title
            diffs=[]
            for row in a.iter_rows(max_row=max(s.max_row,a.max_row),max_col=max(s.max_column,a.max_column)):
                for c in row:
                    if s[c.coordinate].value!=c.value:diffs.append(c)
            structural=s.title in ['02_状态机','00_封面','四维控制面板']
            if not diffs and not structural:continue
            path=sheetpaths[s.title]
            tree=ET.fromstring(z.read(path)); sd=tree.find(q('sheetData'))
            rows={int(r.attrib['r']):r for r in sd}
            cells={c.attrib['r']:c for r in sd for c in r if c.tag==q('c')}
            def getcell(ref):
                if ref in cells:return cells[ref]
                rn=int(re.search(r'\d+',ref)[0]); row=rows.get(rn)
                if row is None:
                    attrs={'r':str(rn)}
                    if s.title=='02_状态机':attrs.update({'ht':'55','customHeight':'1'})
                    row=ET.Element(q('row'),attrs);rows[rn]=row;sd.append(row)
                cell=ET.Element(q('c'),{'r':ref});row.append(cell);cells[ref]=cell
                # Reuse native header/body styles; never import foreign style IDs.
                template='I3' if rn==3 else ('A4' if colnum(ref)==1 else 'D4')
                if s.title=='02_状态机' and template in cells and 's' in cells[template].attrib:
                    cell.set('s',cells[template].attrib['s'])
                return cell
            for c in diffs:
                native=getcell(c.coordinate)
                setpayload(native,c.value,cache[s.title][c.coordinate].value if c.data_type=='f' else None)
                cell_changes.append({'sheet':s.title,'cell':c.coordinate,'before':s[c.coordinate].value,'after':c.value})
            if structural:
                # Transfer only authorized merge changes; leave all other native properties.
                merges=tree.find(q('mergeCells'))
                wanted=[str(m) for m in a.merged_cells.ranges]
                if [str(m) for m in s.merged_cells.ranges]!=wanted:
                    if merges is None:
                        merges=ET.Element(q('mergeCells'));tree.append(merges)
                    merges.clear();merges.set('count',str(len(wanted)))
                    for ref in wanted:ET.SubElement(merges,q('mergeCell'),{'ref':ref})
                if s.title=='四维控制面板':
                    for dest,source in [('D4','D3'),('D5','D3'),('D7','D6')]:
                        c=getcell(dest)
                        if 's' in cells[source].attrib:c.set('s',cells[source].attrib['s'])
                if s.title in ['02_状态机','00_封面']:
                    rn=2 if s.title=='02_状态机' else 10
                    row=rows[rn];row.set('ht','36' if rn==2 else '48');row.set('customHeight','1')
                    dest='A2' if rn==2 else 'A10'
                    template='D4' if rn==2 else 'A12'
                    getcell(dest).set('s',cells[template].attrib.get('s','0'))
                if s.title=='02_状态机':
                    tree.find(q('dimension')).set('ref','A1:N29')
                    cols=tree.find(q('cols'))
                    for col in cols:
                        if col.attrib.get('min')=='3':col.set('width','30')
                    for n,width in [(10,28),(11,18),(12,40),(13,32),(14,48)]:
                        ET.SubElement(cols,q('col'),{'min':str(n),'max':str(n),'width':str(width),'customWidth':'1'})
                    # Format newly populated cells with the matching native body style.
                    for rn in range(4,30):
                        for cn in range(10,15):
                            ref=openpyxl.utils.get_column_letter(cn)+str(rn)
                            c=getcell(ref);c.set('s',cells['D4'].attrib.get('s','0'))
                    for rn in range(27,30):
                        for cn in range(1,10):
                            ref=openpyxl.utils.get_column_letter(cn)+str(rn)
                            template=openpyxl.utils.get_column_letter(cn)+'26'
                            getcell(ref).set('s',cells[template].attrib.get('s','0'))
            # Keep worksheet XML schema order and cell order stable.
            for row in sd:
                row[:]=sorted(row,key=lambda c:colnum(c.attrib['r']))
            sd[:]=sorted(sd,key=lambda r:int(r.attrib['r']))
            if structural and s.title=='02_状态机':
                order=['sheetPr','dimension','sheetViews','sheetFormatPr','cols','sheetData','sheetCalcPr','sheetProtection','protectedRanges','scenarios','autoFilter','sortState','dataConsolidate','customSheetViews','mergeCells','phoneticPr','conditionalFormatting','dataValidations','hyperlinks','printOptions','pageMargins','pageSetup','headerFooter','rowBreaks','colBreaks','customProperties','cellWatches','ignoredErrors','smartTags','drawing','legacyDrawing','legacyDrawingHF','picture','oleObjects','controls','webPublishItems','tableParts','extLst']
                tree[:]=sorted(tree,key=lambda e:order.index(e.tag.split('}')[-1]) if e.tag.split('}')[-1] in order else 100)
            changed_parts[path]=ET.tostring(tree,encoding='utf-8',xml_declaration=True)
        output=TMP/'final'/name;output.parent.mkdir(exist_ok=True)
        with zipfile.ZipFile(output,'w') as dest:
            for item in z.infolist():dest.writestr(item,changed_parts.get(item.filename,z.read(item.filename)))
    # Full semantic value comparison against authored candidate; no export drift allowed.
    verified=openpyxl.load_workbook(output,data_only=False)
    assert verified.sheetnames==after.sheetnames
    for a,v in zip(after,verified):
        for row in a:
            for c in row:assert v[c.coordinate].value==c.value,(name,a.title,c.coordinate,v[c.coordinate].value,c.value)
    with zipfile.ZipFile(original) as z,zipfile.ZipFile(output) as o:
        assert z.read('xl/styles.xml')==o.read('xl/styles.xml')
        assert all(z.read(p)==o.read(p) for p in z.namelist() if p not in changed_parts)
    report.append({'file':name,'changed_cells':len(cell_changes),'changed_parts':list(changed_parts),'changes':cell_changes})
(TMP/'verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
for r in report:print(r['file'],r['changed_cells'],'changed cells;',len(r['changed_parts']),'changed worksheet parts; all other ZIP parts identical')
