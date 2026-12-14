#!/usr/bin/env python3
"""Check course sources, refresh the Mac preview, or run the local course server."""

import argparse
import shutil
import sys

from backend.course import LESSONS, ROOT, course_data, require
from backend.readings import write_browser_bundle
from backend.server import serve, update_browser_data


def scaffold(lesson):
    number = lesson["number"]
    destination = LESSONS / f'vol-{lesson["volume"]:02d}' / f"lesson-{number:02d}"
    require(not destination.exists(), destination, "已有课次文件夹")
    shutil.copytree(ROOT / "templates" / "lesson", destination)
    print(f"已创建 {destination.relative_to(ROOT)}。填写 Markdown 后运行 python3 build.py 查看。")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    choice = parser.add_mutually_exclusive_group()
    choice.add_argument("--check", action="store_true", help="校验 Markdown、课次内链和录音")
    choice.add_argument("--new-lesson", metavar="ID", help="生成已登记课次的 Markdown 模板")
    choice.add_argument("--serve", nargs="?", const=8765, type=int, metavar="PORT", help="启动本地课程服务")
    parser.add_argument("--open", action="store_true", help="启动服务后打开默认浏览器")
    args = parser.parse_args()
    if args.open and args.serve is None:
        parser.error("--open 需与 --serve 一起使用")
    try:
        data = course_data()
        if args.new_lesson:
            require(args.new_lesson in data["lessons"], args.new_lesson, "先在本册目录 index.md 登记该课")
            scaffold(data["lessons"][args.new_lesson])
            return 0
        if args.serve is not None:
            require(0 <= args.serve <= 65535, "--serve", "端口号须在 0–65535 之间")
            serve(data, args.serve, open_browser=args.open)
            return 0
        if not args.check:
            update_browser_data(data)
            write_browser_bundle(ROOT / "backend" / "readings.js")
        print(f'{"源文件有效" if args.check else "Mac 预览数据已更新"} · {len(data["topics"])} 个知识点，'
              f'{len(data["lessons"])} 条课次记录，{len(data["relations"])} 条关联。')
        return 0
    except (OSError, ValueError, KeyError) as error:
        print(f"课程项目构建失败 · {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
