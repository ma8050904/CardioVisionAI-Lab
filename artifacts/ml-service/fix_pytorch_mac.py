def patch_main():
    path = '/Users/mohammedalshourati/.gemini/antigravity/scratch/Cardiovisionai-nos-1/artifacts/ml-service/main.py'
    with open(path, 'r') as f:
        content = f.read()
    if 'torch.set_num_threads(1)' not in content:
        content = content.replace('import torch\n', 'import torch\ntorch.set_num_threads(1)\n')
        with open(path, 'w') as f:
            f.write(content)
patch_main()
