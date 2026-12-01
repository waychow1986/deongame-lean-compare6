# AC1 操作步骤与观察

- 1. 未登录打开 /lobby → 当前地址 https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/login
- 2. 注册 t_o8njclln 后地址 https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/lobby；顶栏积分=1000，筹码=0
- 3. 退出登录后地址 https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/login?reason=logout
- 4. 错误密码登录后地址 https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/login?reason=logout；页面文字含“用户名或密码错误”=true
- 5. 不存在的用户名登录后地址 https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/login?reason=logout；提示同样“用户名或密码错误”=true
- 6. 错误登录后直接打开 /lobby → https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/login
- 7. 正确密码登录后地址 https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/lobby；积分=1000，筹码=0

账号：t_o8njclln
