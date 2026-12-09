import sys; sys.path.insert(0,'/home/claude/tests'); import build
src=open(sys.argv[2]).read(); S=src.split('SCENARIO = """')[1].split('"""')[0]
build.build(sys.argv[1], S)
